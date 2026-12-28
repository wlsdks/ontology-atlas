import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, matchesGlob, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { KNIP_VERSION, SCOPE_CONFIGS, scopesFor } from './scope-configs.mjs';

const HERE = resolve(fileURLToPath(new URL('.', import.meta.url)));
export function assertKnipVersion(root) {
  const manifest = JSON.parse(readFileSync(resolve(root, 'node_modules/knip/package.json'), 'utf8'));
  if (manifest.version !== KNIP_VERSION) throw new Error(`Knip version mismatch: expected ${KNIP_VERSION}, found ${manifest.version}`);
  return manifest.version;
}

function manifestRuntimeEntries(root, cwd) {
  const manifest = JSON.parse(readFileSync(resolve(root, cwd, 'package.json'), 'utf8'));
  const refs = new Set([manifest.main, ...Object.values(manifest.bin ?? {})].filter(Boolean));
  for (const script of Object.values(manifest.scripts ?? {})) {
    for (const match of String(script).matchAll(/(?:^|\s)((?:src|scripts)\/[\w./-]+\.(?:mjs|js|cjs))/g)) refs.add(match[1]);
  }
  return [...refs].sort();
}

export async function materializeConfig(root, scopeName, lane) {
  const scope = SCOPE_CONFIGS[scopeName];
  const config = structuredClone(scope[lane]);
  let entryPatterns = config.entry;
  if (lane === 'runtime' && config.entry.length === 0) entryPatterns = manifestRuntimeEntries(root, scope.cwd);
  return { config: { ...config, treatConfigHintsAsErrors: true }, entryPatterns };
}

export function matchedEntries(root, cwd, patterns, tracked) {
  const prefix = cwd === '.' ? '' : `${cwd.replace(/\/$/, '')}/`;
  const files = tracked ?? execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
  return files
    .filter(file => !prefix || file.startsWith(prefix))
    .map(file => prefix ? file.slice(prefix.length) : file)
    .filter(file => patterns.some(pattern => !pattern.startsWith('!') && matchesGlob(file, pattern)) && !patterns.some(pattern => pattern.startsWith('!') && matchesGlob(file, pattern)))
    .sort();
}

const defaultRun = ({ cwd, args, env }) => promisify(execFile)('pnpm', args, { cwd, env: { ...process.env, ...env }, maxBuffer: Infinity });

const errorDetail = error => [error.message, error.stderr?.toString().trim(), error.stdout?.toString().trim()].filter(Boolean).join(' :: ');

/** One lane's report, or `{ error }` with why there is none. */
async function analyzeLane({ root, scratch, scopeName, lane, knipVersion, runKnip }) {
  const failed = (reason) => ({ error: `${scopeName}/${lane}: ${reason}` });
  const { cwd } = SCOPE_CONFIGS[scopeName];
  const { config, entryPatterns } = await materializeConfig(root, scopeName, lane);
  const entries = matchedEntries(root, cwd, entryPatterns);
  if (entries.length === 0) return failed('entry glob matched zero tracked files');
  const configPath = join(scratch, `${scopeName}-${lane}.knip.mjs`);
  const reportPath = join(scratch, `${scopeName}-${lane}.report.json`);
  const compiler = scopeName === 'frontend' || scopeName === 'scripts' ? ", compilers: { '.css': () => '' }" : '';
  writeFileSync(configPath, `export default { ...${JSON.stringify(config, null, 2)}${compiler} };\n`);
  try {
    await runKnip({ cwd: root, args: ['exec', 'knip', '--directory', cwd, '--config', configPath, '--reporter', resolve(HERE, 'knip-reporter.mjs'), '--no-progress', '--no-exit-code'], env: { OATLAS_DEAD_CODE_REPORT_FILE: reportPath, OATLAS_DEAD_CODE_SCOPE: scopeName, OATLAS_DEAD_CODE_LANE: lane, OATLAS_DEAD_CODE_KNIP_VERSION: knipVersion, OATLAS_DEAD_CODE_ROOT: root } });
  } catch (error) {
    return failed(`Knip failed: ${errorDetail(error)}`);
  }
  if (!existsSync(reportPath)) return failed('reporter produced no report');
  let report;
  try { report = JSON.parse(readFileSync(reportPath, 'utf8')); }
  catch (error) { return failed(`malformed reporter JSON: ${error.message}`); }
  if (!Array.isArray(report.findings)) return failed('reporter findings must be an array');
  if (!Number.isFinite(report.processed) || report.processed < 0 || !Number.isFinite(report.total) || report.total < 0) return failed('reporter counters must be finite non-negative numbers');
  if (report.processed === 0) return failed('Knip processed zero files');
  return { lane: { scope: scopeName, lane, entries: entries.length, processed: report.processed, total: report.total, findings: report.findings } };
}

/** Every lane at once: each is a Knip run of its own over other files, with its own config and report. */
export async function analyzeDeadCode({ root = process.cwd(), scope = 'all', runKnip = defaultRun, scratchParent = '/tmp' } = {}) {
  let knipVersion;
  let scratch;
  try {
    knipVersion = assertKnipVersion(root);
    scratch = mkdtempSync(join(scratchParent, 'ontology-atlas-deadcode-'));
    const asked = scopesFor(scope).flatMap((scopeName) => ['runtime', 'verification'].map((lane) => ({ scopeName, lane })));
    const results = await Promise.all(asked.map((one) => analyzeLane({ root, scratch, knipVersion, runKnip, ...one })));
    const errors = results.flatMap(({ error }) => error ?? []);
    return { knipVersion, lanes: results.flatMap(({ lane }) => lane ?? []), errors, exitCode: errors.length > 0 ? 2 : 0 };
  } catch (error) {
    return { knipVersion, lanes: [], errors: [`dead-code analyzer setup failed: ${error instanceof Error ? error.message : String(error)}`], exitCode: 2 };
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}
