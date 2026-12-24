#!/usr/bin/env node
// Bramka Zapiecka: jedna komenda, która mówi PASS albo FAIL, zanim cokolwiek pójdzie na telefony.
//
//   node tools/gate.mjs          pełna bramka: typecheck, testy, zgodność bibliotek, eksport na Androida
//   node tools/gate.mjs --fast   szybka pętla: tylko typecheck i testy
//   node tools/gate.mjs --json   wynik jako JSON na stdout (dla innych narzędzi)
//   --strict-deps                niezgodne wersje bibliotek (expo install --check) blokują zamiast ostrzegać;
//                                używaj przed nowym APK, bo aktualizacja bibliotek zmienia kod natywny
//   --strict-lint                ostrzeżenia lintu blokują (gdy jest eslint.config.*)
//
// Działa z dowolnego folderu (ścieżki liczy od mobile/). Bez bash, bez npx: woła node i lokalne binarki.
// Wynik zapisuje w mobile/.expo/gate-pass.json; strażnik wysyłki (hook-release-guard.mjs) wymaga
// świeżego PASS z pełnego przebiegu, zanim pozwoli na `eas update` albo `eas build`.
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { MOBILE, writeMarker, sourceHash, tail } from './gate-lib.mjs';

const args = new Set(process.argv.slice(2));
const fast = args.has('--fast');
const asJson = args.has('--json');
const strictLint = args.has('--strict-lint');
const strictDeps = args.has('--strict-deps');
const mode = fast ? 'fast' : 'full';
const steps = [];
const say = (s) => { if (!asJson) process.stdout.write(s + '\n'); };
const bin = (...p) => path.join(MOBILE, 'node_modules', ...p);
const expoCli = bin('expo', 'bin', 'cli');
const env = { ...process.env, CI: '1', FORCE_COLOR: '0', EXPO_NO_TELEMETRY: '1', NODE_NO_WARNINGS: '1' };

function exec(cmdArgs, extra = {}) {
  const r = spawnSync(process.execPath, cmdArgs, { cwd: MOBILE, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024, ...extra });
  return { status: r.status ?? 1, out: (r.stdout || '') + (r.stderr || '') };
}

// To samo bez czekania, w podanej strefie czasowej
const execIn = (tz, cmdArgs) => new Promise((done) => {
  execFile(process.execPath, cmdArgs, { cwd: MOBILE, encoding: 'utf8', env: { ...env, TZ: tz }, maxBuffer: 64 * 1024 * 1024 },
    (error, stdout, stderr) => done({ tz, ok: !error, out: stdout + stderr }));
});

async function step(name, fn, { soft = false } = {}) {
  const t0 = Date.now();
  say(`\n> ${name}`);
  const { ok, detail } = await fn();
  const secs = Math.round((Date.now() - t0) / 1000);
  const state = ok ? 'OK' : soft ? 'UWAGA' : 'FAIL';
  steps.push({ name, ok: ok || soft, state, secs, detail: ok ? '' : detail });
  say(`  ${state} (${secs} s)` + (ok ? '' : `\n${detail}`));
}

// 1. Typecheck (przyrostowo: pamięć w .expo/tsbuildinfo, poza gitem)
await step('typecheck: tsc --noEmit', () => {
  const r = exec([bin('typescript', 'bin', 'tsc'), '--noEmit', '--incremental', '--tsBuildInfoFile', '.expo/tsbuildinfo', '--pretty', 'false']);
  const errors = r.out.split(/\r?\n/).filter((l) => /error TS\d+/.test(l));
  return { ok: r.status === 0, detail: errors.slice(0, 30).join('\n') + (errors.length > 30 ? `\n... i ${errors.length - 30} więcej` : '') || tail(r.out) };
});

// 2. Testy jednostkowe: każdy plik osobno, naraz w czasie polskim (telefon klienta) i w UTC (serwer GitHuba).
//    Test, który liczy godziny w strefie komputera, pada już tutaj, a nie dopiero po pushu.
const ZONES = ['Europe/Warsaw', 'UTC'];
await step('testy: mobile/tests/*.test.mjs', async () => {
  const dir = path.join(MOBILE, 'tests');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort();
  const failed = [];
  for (const f of files) {
    const runs = await Promise.all(ZONES.map((tz) => execIn(tz, ['--experimental-strip-types', '--import', './tests/register.mjs', `tests/${f}`])));
    const bad = runs.filter((r) => !r.ok);
    if (bad.length) failed.push(bad.map((r) => `${f} (${r.tz})\n${tail(r.out, 15)}`).join('\n'));
    say(`  ${bad.length ? 'PADŁ' : 'ok  '} ${f}${bad.length ? ` (${bad.map((r) => r.tz).join(', ')})` : ''}`);
  }
  return { ok: failed.length === 0, detail: `${failed.length} z ${files.length} plików padło:\n${failed.join('\n\n')}` };
});

// 3. Lint, jeśli projekt ma konfigurację ESLint (expo lint). Domyślnie tylko ostrzega; --strict-lint blokuje.
const hasEslint = ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs'].some((f) => fs.existsSync(path.join(MOBILE, f)));
if (hasEslint) {
  await step('lint: expo lint', () => {
    const r = exec([expoCli, 'lint']);
    return { ok: r.status === 0, detail: tail(r.out, 30) };
  }, { soft: !strictLint });
} else {
  say('\n> lint: pominięty (brak eslint.config.*; włączysz przez `npx expo lint`)');
}

if (!fast) {
  // 4. Biblioteki zgodne z Expo SDK. Domyślnie ostrzeżenie: łatki React Native i expo-updates zmieniają
  //    kod natywny, więc aktualizujemy je razem z nowym APK (`npx expo install --fix`), nie przed OTA.
  await step('biblioteki: expo install --check', () => {
    const r = exec([expoCli, 'install', '--check']);
    return { ok: r.status === 0, detail: tail(r.out, 25) + (strictDeps ? '' : '\n  (ostrzeżenie: aktualizacja przy następnym APK; blokada przez --strict-deps)') };
  }, { soft: !strictDeps });

  // 5. Paczka na Androida kompiluje się w całości (to, co dostają telefony przez OTA)
  await step('eksport: expo export --platform android', () => {
    const outDir = path.join(MOBILE, '.expo', 'gate-export');
    fs.rmSync(outDir, { recursive: true, force: true });
    const r = exec([expoCli, 'export', '--platform', 'android', '--output-dir', '.expo/gate-export']);
    const bundle = fs.existsSync(path.join(outDir, 'metadata.json'));
    return { ok: r.status === 0 && bundle, detail: tail(r.out, 30) };
  });
}

const failed = steps.filter((s) => !s.ok);
const result = failed.length ? 'FAIL' : 'PASS';
const summary = { result, mode, hash: sourceHash(), steps: steps.map(({ name, state, secs }) => ({ name, state, secs })) };
writeMarker(summary);

if (asJson) {
  process.stdout.write(JSON.stringify({ ...summary, failed: failed.map((s) => ({ name: s.name, detail: s.detail })) }, null, 2) + '\n');
} else {
  const warned = steps.filter((s) => s.state === 'UWAGA');
  say(`\nRESULT: ${result}${failed.length ? ` (${failed.length} ${failed.length === 1 ? 'krok padł' : 'kroki padły'}: ${failed.map((s) => s.name).join('; ')})` : ''} [${mode}]`);
  if (warned.length) say(`UWAGA: ${warned.map((s) => s.name).join('; ')}. Nie blokuje, ale wraca przy każdym przebiegu.`);
  if (result === 'PASS' && fast) say('Uwaga: to była szybka bramka. Przed wysyłką na telefony uruchom pełną: node tools/gate.mjs');
}
process.exit(failed.length ? 1 : 0);
