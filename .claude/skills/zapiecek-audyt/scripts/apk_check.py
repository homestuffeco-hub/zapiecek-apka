"""Offline APK check, Python standard library only (no Java, no Android SDK).

Usage: py -I apk_check.py <file.apk> [--json]

Reads the binary AndroidManifest.xml, the JS/Hermes bundle, DEX, native libraries and the
APK Signing Block. It reports facts; the auditor decides severity.
It does NOT verify the signature cryptographically (that needs apksigner).
Exit code: 0 = read OK, 2 = file could not be read.
"""
import base64
import hashlib
import json
import re
import struct
import sys
import zipfile

ANDROID_NS = "http://schemas.android.com/apk/res/android"
# Attribute names can be stripped from the string pool, so the resource IDs are the fallback.
ATTR_IDS = {
    0x01010003: "name", 0x01010006: "permission", 0x01010007: "readPermission",
    0x01010008: "writePermission", 0x01010009: "protectionLevel", 0x0101000E: "enabled",
    0x0101000F: "debuggable", 0x01010010: "exported", 0x01010012: "taskAffinity",
    0x01010018: "authorities", 0x0101001B: "grantUriPermissions", 0x0101001D: "launchMode",
    0x01010027: "scheme", 0x01010028: "host", 0x0101020C: "minSdkVersion",
    0x0101021B: "versionCode", 0x0101021C: "versionName", 0x01010270: "targetSdkVersion",
    0x01010272: "testOnly", 0x01010280: "allowBackup", 0x010104EA: "extractNativeLibs",
    0x010104EC: "usesCleartextTraffic", 0x010104EE: "autoVerify",
    0x01010527: "networkSecurityConfig",
}

SECRETS = [  # (label, regex) - values are always masked in the output
    # Hermes glues the bare prefix from supabase-js to an Expo Router constant: that is not a key
    ("Supabase secret key", rb"sb_secret_(?!_internal_expo_router)[A-Za-z0-9_\-]{20,}"),
    ("Private key (PEM)", rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\s*[A-Za-z0-9+/]{20,}"),
    ("AWS access key", rb"AKIA[0-9A-Z]{16}"),
    ("Stripe secret key", rb"[sr]k_live_[0-9A-Za-z]{24,}"),
    ("GitHub token", rb"gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,}"),
    ("Slack token", rb"xox[baprs]-[0-9A-Za-z\-]{20,}"),
    ("SendGrid key", rb"SG\.[A-Za-z0-9_\-]{22}\.[A-Za-z0-9_\-]{43}"),
    ("Anthropic/OpenAI key", rb"sk-(?:ant|proj)-[A-Za-z0-9_\-]{30,}"),
    ("Google OAuth client secret", rb"GOCSPX-[A-Za-z0-9_\-]{28}"),
]
PUBLIC = [  # public by design: report, judge by restrictions, not by presence
    ("Supabase publishable key", rb"sb_publishable_[A-Za-z0-9_\-]{20,}"),
    ("Google API key", rb"AIza[0-9A-Za-z_\-]{35}"),
]
JWT = rb"eyJ[A-Za-z0-9_\-]{10,}\.(eyJ[A-Za-z0-9_\-]{10,})\.[A-Za-z0-9_\-]{10,}"


def mask(value):
    text = value.decode("latin-1")
    return text[:14] + "…(%d znaków)" % len(text)


def parse_axml(data):
    """Return a list of (depth, tag, {attribute: value}) from a binary XML file."""
    if struct.unpack_from("<H", data, 0)[0] != 0x0003:
        raise ValueError("AndroidManifest.xml is not binary XML")
    strings, ids, out, depth = [], [], [], 0
    pos = struct.unpack_from("<H", data, 2)[0]
    while pos + 8 <= len(data):
        kind, head, size = struct.unpack_from("<HHI", data, pos)
        if size < 8:
            break
        if kind == 0x0001:
            count, _, flags, start, _ = struct.unpack_from("<5I", data, pos + 8)
            offsets = struct.unpack_from("<%dI" % count, data, pos + head)
            for off in offsets:
                p = pos + start + off
                if flags & 0x100:  # UTF-8: character count, then byte count
                    p += 2 if data[p] & 0x80 else 1
                    n = data[p]
                    p += 1
                    if n & 0x80:
                        n = ((n & 0x7F) << 8) | data[p]
                        p += 1
                    strings.append(data[p:p + n].decode("utf-8", "replace"))
                else:
                    n = struct.unpack_from("<H", data, p)[0]
                    p += 2
                    if n & 0x8000:
                        n = ((n & 0x7FFF) << 16) | struct.unpack_from("<H", data, p)[0]
                        p += 2
                    strings.append(data[p:p + 2 * n].decode("utf-16-le", "replace"))
        elif kind == 0x0180:
            ids = struct.unpack_from("<%dI" % ((size - head) // 4), data, pos + head)
        elif kind == 0x0102:
            ext = pos + head
            name = struct.unpack_from("<I", data, ext + 4)[0]
            a_start, a_size, a_count = struct.unpack_from("<3H", data, ext + 8)
            attrs = {}
            for i in range(a_count):
                p = ext + a_start + i * a_size
                _, a_name, raw, _, _, vtype, val = struct.unpack_from("<IIIHBBI", data, p)
                key = strings[a_name] if a_name < len(strings) else ""
                if a_name < len(ids):
                    key = ATTR_IDS.get(ids[a_name], key or "0x%08x" % ids[a_name])
                if vtype == 0x03:
                    value = strings[val] if val < len(strings) else ""
                elif vtype == 0x12:
                    value = val != 0
                elif vtype in (0x10, 0x11):
                    value = val
                elif vtype == 0x01:
                    value = "@0x%08x" % val
                else:
                    value = strings[raw] if raw < len(strings) else val
                attrs[key] = value
            out.append((depth, strings[name], attrs))
            depth += 1
        elif kind == 0x0103:
            depth -= 1
        pos += size
    return out


def read_manifest(nodes):
    info = {"permissions": [], "custom_permissions": [], "exported": [], "links": []}
    component = None
    for _, tag, a in nodes:
        if tag == "manifest":
            info.update(package=a.get("package"), version=a.get("versionName"), version_code=a.get("versionCode"))
        elif tag == "uses-sdk":
            info.update(min_sdk=a.get("minSdkVersion"), target_sdk=a.get("targetSdkVersion"))
        elif tag.startswith("uses-permission"):
            info["permissions"].append(a.get("name"))
        elif tag == "permission":
            info["custom_permissions"].append({"name": a.get("name"), "protectionLevel": a.get("protectionLevel", 0)})
        elif tag == "application":
            for k in ("debuggable", "testOnly", "allowBackup", "usesCleartextTraffic", "networkSecurityConfig", "extractNativeLibs"):
                info[k] = a.get(k)
        elif tag in ("activity", "activity-alias", "service", "receiver", "provider"):
            component = {"type": tag, "name": a.get("name"), "exported": a.get("exported"), "actions": [], "categories": []}
            for k in ("permission", "readPermission", "writePermission", "authorities", "grantUriPermissions", "taskAffinity", "launchMode", "enabled"):
                if k in a:
                    component[k] = a[k]
            info["exported"].append(component)
        elif tag == "action" and component:
            component["actions"].append(a.get("name"))
        elif tag == "category" and component:
            component["categories"].append(a.get("name"))
        elif tag == "data" and component and (a.get("scheme") or a.get("host")):
            info["links"].append({"component": component["name"], "scheme": a.get("scheme"), "host": a.get("host")})
    # exported=None with an intent-filter means "true" below API 31, and an install error from API 31
    info["exported"] = [c for c in info["exported"] if c["exported"] or (c["exported"] is None and c["actions"])]
    return info


def scan_secrets(zf):
    hits, public, http, bundle = [], [], set(), None
    for e in zf.infolist():
        n = e.filename
        if not re.match(r"(assets/|classes\d*\.dex$|resources\.arsc$|res/raw/|res/xml/)", n) or re.search(r"\.(ttf|otf|png|jpe?g|webp|mp3|mp4)$", n, re.I):
            continue
        data = zf.read(e)
        if n.endswith(".bundle"):
            hermes = data[:8] == bytes.fromhex("c61fbc03c103191f")
            bundle = {"file": n, "bytes": len(data), "hermes": hermes, "bytecode": struct.unpack_from("<I", data, 8)[0] if hermes else None}
            # Hermes stores strings back to back, so a URL can run into the next string: check the source.
            http |= {m.decode("latin-1")[:80] for m in re.findall(rb"http://[A-Za-z0-9.\-]{3,60}", data)}
        # The second view catches UTF-16 strings.
        for view in (data, data.replace(b"\x00", b"")):
            for label, rx in SECRETS:
                hits += [(label, n, mask(m)) for m in re.findall(rx, view)]
            for label, rx in PUBLIC:
                public += [(label, n, mask(m)) for m in re.findall(rx, view)]
            for m in re.finditer(JWT, view):
                try:
                    body = m.group(1)
                    role = json.loads(base64.urlsafe_b64decode(body + b"=" * (-len(body) % 4))).get("role")
                except (ValueError, AttributeError):
                    continue
                (public if role == "anon" else hits).append(("JWT role=%s" % role, n, mask(m.group(0))))
    extra = [e.filename for e in zf.infolist() if re.search(r"(\.map|\.env[^/]*|\.jks|\.keystore|\.p12|\.pem|service-?account[^/]*\.json)$", e.filename, re.I)]
    return sorted(set(hits)), sorted(set(public)), sorted(http), bundle, extra


def check_16kb(path, zf):
    """64-bit libraries need LOAD segments aligned to 16 KB; uncompressed ones also inside the zip."""
    bad, total = [], 0
    with open(path, "rb") as f:
        for e in zf.infolist():
            if not re.match(r"lib/(arm64-v8a|x86_64)/.+\.so$", e.filename):
                continue
            total += 1
            so = zf.read(e)
            if so[:5] != b"\x7fELF\x02":
                bad.append((e.filename, "not a 64-bit ELF"))
                continue
            phoff, = struct.unpack_from("<Q", so, 32)
            phsize, phnum = struct.unpack_from("<HH", so, 54)
            aligns = [struct.unpack_from("<Q", so, phoff + i * phsize + 48)[0] for i in range(phnum)
                      if struct.unpack_from("<I", so, phoff + i * phsize)[0] == 1]
            if aligns and min(aligns) < 16384:
                bad.append((e.filename, "ELF align %d" % min(aligns)))
            if e.compress_type == 0:
                f.seek(e.header_offset + 26)
                n, x = struct.unpack("<HH", f.read(4))
                if (e.header_offset + 30 + n + x) % 16384:
                    bad.append((e.filename, "zip offset not aligned"))
    return {"checked": total, "bad": bad}


def lp(buf, pos):
    """Read one uint32 length-prefixed chunk: (chunk, next position)."""
    n = struct.unpack_from("<I", buf, pos)[0]
    return buf[pos + 4:pos + 4 + n], pos + 4 + n


def read_signing(path, zf):
    result = {"v1": any(re.match(r"META-INF/[^/]+\.(RSA|DSA|EC)$", n) for n in zf.namelist()), "schemes": [], "cert_sha256": [], "debug_cert": False}
    with open(path, "rb") as f:
        f.seek(zf.start_dir - 24)
        tail = f.read(24)
        if tail[8:] != b"APK Sig Block 42":
            return result
        size = struct.unpack("<Q", tail[:8])[0]
        f.seek(zf.start_dir - size)
        block = f.read(size - 24)
    names = {0x7109871A: "v2", 0xF05368C0: "v3", 0x1B93AD61: "v3.1"}
    pos = 0
    while pos + 12 <= len(block):
        n, ident = struct.unpack_from("<QI", block, pos)
        body, pos = block[pos + 12:pos + 8 + n], pos + 8 + n
        if ident not in names:
            continue
        result["schemes"].append(names[ident])
        signers, _ = lp(body, 0)
        signer, _ = lp(signers, 0)
        signed, _ = lp(signer, 0)
        _, p = lp(signed, 0)  # skip digests
        certs, _ = lp(signed, p)
        cert, _ = lp(certs, 0)
        digest = hashlib.sha256(cert).hexdigest()
        if digest not in result["cert_sha256"]:
            result["cert_sha256"].append(digest)
        result["debug_cert"] |= b"Android Debug" in cert
    return result


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1:
        print(__doc__)
        return 2
    path = args[0]
    try:
        with open(path, "rb") as f:
            sha = hashlib.sha256()
            for part in iter(lambda: f.read(1 << 20), b""):
                sha.update(part)
        with zipfile.ZipFile(path) as zf:
            man = read_manifest(parse_axml(zf.read("AndroidManifest.xml")))
            hits, public, http, bundle, extra = scan_secrets(zf)
            report = {"file": path, "sha256": sha.hexdigest(), "manifest": man, "bundle": bundle, "secrets": hits,
                      "public_keys": public, "http_urls": http, "suspicious_files": extra,
                      "page_16kb": check_16kb(path, zf), "signing": read_signing(path, zf)}
    except (OSError, KeyError, ValueError, struct.error, zipfile.BadZipFile) as e:
        print("Nie udało się odczytać pliku: %s: %s" % (type(e).__name__, e), file=sys.stderr)
        return 2
    if "--json" in sys.argv:
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0
    print("PLIK      %s\nSHA-256   %s" % (path, report["sha256"]))
    print("APLIKACJA %s %s (%s), minSdk %s, targetSdk %s" % (man.get("package"), man.get("version"), man.get("version_code"), man.get("min_sdk"), man.get("target_sdk")))
    print("\nUSTAWIENIA (None = brak wpisu, działa wartość domyślna Androida)")
    for k in ("debuggable", "testOnly", "allowBackup", "usesCleartextTraffic", "networkSecurityConfig", "extractNativeLibs"):
        print("  %-22s %s" % (k, man.get(k)))
    print("\nUPRAWNIENIA (%d)" % len(man["permissions"]))
    for p in man["permissions"]:
        print("  " + str(p))
    for p in man["custom_permissions"]:
        print("  własne: %(name)s protectionLevel=%(protectionLevel)s" % p)
    print("\nKOMPONENTY DOSTĘPNE DLA INNYCH APLIKACJI (%d)" % len(man["exported"]))
    for c in man["exported"]:
        print("  %s %s | uprawnienie: %s" % (c["type"], c["name"], c.get("permission") or "BRAK"))
        if c["actions"]:
            print("      akcje: " + ", ".join(map(str, c["actions"])))
    print("\nLINKI OTWIERAJĄCE APLIKACJĘ")
    for x in man["links"]:
        print("  %(scheme)s://%(host)s → %(component)s" % x)
    print("\nPACZKA JS %s" % json.dumps(bundle, ensure_ascii=False))
    for title, rows in (("SEKRETY (wartości zasłonięte)", hits), ("KLUCZE JAWNE Z ZAŁOŻENIA", public), ("PODEJRZANE PLIKI", extra), ("ADRESY http:// W PACZCE JS", http)):
        print("\n%s: %d" % (title, len(rows)))
        for r in rows:
            print("  " + (" | ".join(r) if isinstance(r, tuple) else r))
    p16 = report["page_16kb"]
    print("\nPAMIĘĆ 16 KB: sprawdzone biblioteki 64-bit: %d, złe: %d" % (p16["checked"], len(p16["bad"])))
    for r in p16["bad"]:
        print("  %s: %s" % r)
    print("\nPODPIS %s (odczytany, nie zweryfikowany)" % json.dumps(report["signing"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
