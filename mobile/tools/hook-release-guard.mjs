// Hook Claude Code (PreToolUse): strażnik wysyłki na telefony.
// Blokuje `eas update` i `eas build` (z konsoli) oraz build_run i workflow_run (connector Expo),
// dopóki nie ma świeżego PASS z PEŁNEJ bramki (node tools/gate.mjs) dla aktualnego kodu.
// Nie dotyczy: update:list, update:rollback, build:list, eas deploy (strona www), migracji bazy.
import fs from 'node:fs';
import { markerStatus } from './gate-lib.mjs';

let data = {};
try {
  data = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}
const toolName = String(data.tool_name || '');
const command = String(data.tool_input?.command || '');

const shellRelease =
  /\beas(-cli)?(@[\w.^~-]+)?\s+(update|build)(\s|$)/.test(command) && !/\s--help\b/.test(command);
const mcpRelease = /__(build_run|workflow_run)$/.test(toolName);
if (!shellRelease && !mcpRelease) process.exit(0);

const st = markerStatus(90);
if (st.ok && st.mode === 'full') process.exit(0);

const why = st.ok ? 'ostatni przebieg był tylko szybki (--fast)' : st.why;
process.stderr.write(
  `STOP: wysyłka na telefony bez pełnej bramki (${why}).\n` +
    `Uruchom w mobile/:  node tools/gate.mjs   (typecheck, testy, biblioteki, eksport) i po RESULT: PASS ponów tę komendę.\n`,
);
process.exit(2);
