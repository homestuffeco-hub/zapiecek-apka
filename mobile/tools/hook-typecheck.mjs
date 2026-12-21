// Hook Claude Code (PostToolUse na Edit/Write): po każdej zmianie pliku .ts/.tsx w aplikacji
// uruchamia typecheck. Gdy są błędy, zwraca je Claude'owi (kod wyjścia 2), żeby poprawił od razu,
// a nie dowiedział się o nich z telefonu Pawła.
// Wejście: JSON hooka na stdin (tool_input.file_path). Pliki spoza mobile/app, src, components, constants są pomijane.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { MOBILE } from './gate-lib.mjs';

let data = {};
try {
  data = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}
const file = data.tool_input?.file_path || '';
if (!file) process.exit(0);
const rel = path.relative(MOBILE, path.resolve(file)).replace(/\\/g, '/');
if (rel.startsWith('..') || !/\.(ts|tsx)$/.test(rel) || !/^(app|src|components|constants)\//.test(rel)) process.exit(0);

const r = spawnSync(
  process.execPath,
  [path.join(MOBILE, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit', '--incremental', '--tsBuildInfoFile', '.expo/tsbuildinfo', '--pretty', 'false'],
  { cwd: MOBILE, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0' }, maxBuffer: 64 * 1024 * 1024 },
);
if (r.status === 0) process.exit(0);

const lines = ((r.stdout || '') + (r.stderr || '')).split(/\r?\n/).filter((l) => /error TS\d+/.test(l));
const shown = lines.slice(0, 25).join('\n') + (lines.length > 25 ? `\n... i ${lines.length - 25} więcej` : '');
process.stderr.write(`Typecheck po edycji ${rel}: ${lines.length} błędów TypeScript. Popraw je, zanim pójdziesz dalej.\n${shown}\n`);
process.exit(2);
