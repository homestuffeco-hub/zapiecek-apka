// Wspólne funkcje bramki Zapiecka: gdzie jest mobile/, znacznik ostatniego przebiegu,
// odcisk kodu (żeby wiedzieć, czy coś zmieniło się od ostatniego PASS).
// Zero zależności, działa na Windowsie bez bash.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const MOBILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MARKER = path.join(MOBILE, '.expo', 'gate-pass.json');

// Co liczy się jako „kod aplikacji”: zmiana w tych miejscach unieważnia ostatni PASS.
export const WATCHED = ['app', 'src', 'components', 'constants', 'assets', 'index.js', 'app.json', 'eas.json', 'package.json', 'tsconfig.json'];

export function sourceHash() {
  const h = crypto.createHash('sha256');
  const walk = (p) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(p).sort()) walk(path.join(p, name));
      return;
    }
    h.update(`${path.relative(MOBILE, p)}|${st.size}|${Math.round(st.mtimeMs)}\n`);
  };
  for (const w of WATCHED) {
    const p = path.join(MOBILE, w);
    if (fs.existsSync(p)) walk(p);
  }
  return h.digest('hex').slice(0, 16);
}

export function readMarker() {
  try {
    return JSON.parse(fs.readFileSync(MARKER, 'utf8'));
  } catch {
    return null;
  }
}

export function writeMarker(data) {
  fs.mkdirSync(path.dirname(MARKER), { recursive: true });
  fs.writeFileSync(MARKER, JSON.stringify({ ...data, time: new Date().toISOString() }, null, 2) + '\n');
}

// Czy ostatni przebieg jest ważny: PASS, ten sam kod, nie starszy niż maxMinutes.
export function markerStatus(maxMinutes = 90) {
  const m = readMarker();
  if (!m) return { ok: false, why: 'bramka nie była uruchomiona' };
  if (m.result !== 'PASS') return { ok: false, why: `ostatnia bramka: ${m.result}` };
  if (m.hash !== sourceHash()) return { ok: false, why: 'kod zmienił się po ostatniej bramce' };
  const age = (Date.now() - Date.parse(m.time)) / 60000;
  if (age > maxMinutes) return { ok: false, why: `bramka sprzed ${Math.round(age)} min` };
  return { ok: true, mode: m.mode, time: m.time };
}

export function tail(text, lines = 40) {
  const all = String(text).replace(/\r/g, '').split('\n').filter((l) => l.trim());
  return all.slice(-lines).join('\n');
}
