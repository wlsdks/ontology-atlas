/**
 * Browser passes, one per spec file.
 *
 * A spec's key holds the flags, the spec and everything it imports under the repository, the files
 * and folders its sources name (`literalPaths`), `playwright.config.ts` with its imports, the served
 * app, the `site-data` program's sources, the generated data, the root manifests, the installed
 * packages, the Playwright, browser and Node versions and the environment. The served app is the
 * content of the built folders, or for the dev server every file the bundle is built from.
 *
 * A spec that asks whether a path exists reads names no source holds, so it is keyed on the whole
 * content tree, and one that runs Git on the commit too. A spec that samples time or frames, starts
 * any other program, reads a computed variable, or has an import that does not resolve has no key: it
 * always runs, and the run names why (`specRefusal`).
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { release } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';

import { siteDataInputsDigest } from '../../../packaging/build-site-data.mjs';
import { SITE_DATA_MODULE } from '../../import-graph/test-reach.mjs';
import { isBuildInput } from '../../../web/build-unless-built.mjs';
import { APP_FOLDER, SITE_FOLDER } from '../../web/built-folders.mjs';
import { boundedClosure, environmentFingerprint, generatedFingerprint, rootFiles } from '../check-passes.mjs';
import { listenerDirectory } from '../playwright-server-owner.mjs';
import { literalPaths } from './named-paths.mjs';
import { hashFolder } from './snapshot.mjs';

const STATIC = 'PLAYWRIGHT_STATIC=1 ';
const PREFIX = 'pnpm exec playwright test';
const SPEC = /^tests\/e2e\/[\w./-]+\.spec\.ts$/;
/** Flags that leave the report and the outcome of each file as they are. */
const FLAG = /^--(?:project|workers|grep|grep-invert)=[\w@./|-]+$/;
const CONFIG = 'playwright.config.ts';
const TIMED_LIST = 'tests/e2e/post-merge-specs.ts';
/** Started by the configuration as a command, so no import shows it. */
const STATIC_SERVER = 'scripts/web/serve-built-folder.mjs';
/** The build's stamp names every file of the checkout, also those the folders hold nothing of. */
const BUILD_STAMP = '.build-inputs';
const DEV_PORT = 3100;
const INSTALLED = ['node_modules/.pnpm/lock.yaml', 'node_modules/@playwright/test/package.json'];

/** A spec outside the timed list, or a helper, that still reads a clock or waits out a window. */
const READS_CLOCK = /\bperformance\.now\b|\bPerformanceObserver\b|\bwaitForTimeout\b/;
/** A spec's own loop over frames, and time it took between two wall-clock reads. */
const SAMPLES_FRAMES = /\brequestAnimationFrame\(\s*(?!resolve\b|done\b)[A-Za-z_]\w*\s*\)/;
const TIMES_ITSELF = /\b(\w+)\s*=\s*Date\.now\(\)[\s\S]*\bDate\.now\(\)\s*-\s*\1\b/;
/**
 * The helpers whose clock only stamps or paces a fake, or bounds a wait, so no verdict is a time:
 * what runs inside the page cannot import one shared clock. A spec that imports any other helper
 * reading a clock samples time.
 */
export const PACING_HELPERS = [
  'tests/e2e/agent-talks.ts',
  'tests/e2e/desktop-rail-arrival-harness.ts',
  'tests/e2e/gesture-kit/frame-recorder.ts',
  'tests/e2e/gesture-kit/gesture-stage.ts',
  'tests/e2e/library-work-harness.ts',
  'tests/e2e/settle.ts',
];
/** Starts only the program its caller names, so the caller is judged (`programsOf`), not this file. */
const PROGRAM_STARTER = 'scripts/lib/spawn-with-input.mjs';
/** What reads the `site-data` program's inputs. All it finds is in that program's digest, which every key holds. */
const SITE_DATA_READERS = new Set([SITE_DATA_MODULE, 'scripts/lib/packaging/program-inputs.mjs']);
const CODE = /\.[cm]?[jt]sx?$/;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*).*$/gm;
const COMPUTED_IMPORT = /\bimport\(\s*[^'"\s)]/;
const COMPUTED_VARIABLE = /\bprocess\.env\s*(?:\[|[;),}]|$)/m;
const VARIABLE = /\benv\.([A-Z][A-Z0-9_]*)\b/g;
const PROGRAM_CALL = /\b(?:execFileSync|execFile|execSync|spawnWithInput|spawnSync|spawn|fork)\(\s*([^,)]*)/g;

/** The Playwright step `command` is, or null when a token is not a plain spec file or a known flag. */
export function parseBrowserStep(command) {
  const served = command.startsWith(STATIC) ? STATIC : '';
  const rest = command.slice(served.length);
  if (!rest.startsWith(`${PREFIX} `)) return null;
  const tokens = rest.slice(PREFIX.length).trim().split(/\s+/);
  const units = [...new Set(tokens.filter((token) => !token.startsWith('-')))];
  const flags = tokens.filter((token) => token.startsWith('-'));
  if (units.length === 0 || !units.every((unit) => SPEC.test(unit)) || !flags.every((flag) => FLAG.test(flag))) return null;
  const line = (files, extra = []) => [PREFIX, ...flags, ...extra, ...files].join(' ');
  return {
    kind: 'browser', units, flags, static: served !== '',
    partCommand: (files) => `${served}${line(files)}`,
    runCommand: (files, report) => `PLAYWRIGHT_JSON_OUTPUT_FILE=${report} ${served}${line(files, ['--reporter=list,json'])}`,
  };
}

/** The specs that sample time or frames (`TIMED_SPECS`), or null when the list cannot be read. */
export function timedSpecs(text) {
  const list = /\bTIMED_SPECS\s*=\s*\[([\s\S]*?)\]/.exec(text.replace(COMMENT_LINE, ''))?.[1];
  const specs = [...(list ?? '').matchAll(/["']([\w./-]+\.spec\.ts)["']/g)].map((match) => `tests/e2e/${match[1]}`);
  return specs.length === 0 ? null : new Set(specs);
}

function servedApp(step, { root, snapshot, env, listening }) {
  if (step.static) {
    const folders = [APP_FOLDER, SITE_FOLDER].map((folder) => hashFolder(join(root, folder), { leave: [BUILD_STAMP] }));
    return folders.includes(null) ? null : folders.join('\0');
  }
  // The dev server reads `.env` files Git ignores, and one already running kept the environment it started with.
  if (readdirSync(root).some((name) => name.startsWith('.env') && name !== '.env.example')) return null;
  const address = env.PLAYWRIGHT_BASE_URL ? new URL(env.PLAYWRIGHT_BASE_URL) : null;
  if (address && address.hostname !== '127.0.0.1' && address.hostname !== 'localhost') return null;
  if (listening(address?.hostname ?? '127.0.0.1', address?.port || DEV_PORT)) return null;
  const hash = createHash('sha256');
  for (const path of snapshot.paths) if (isBuildInput(path)) hash.update(`${path}\0${snapshot.files.get(path)}\0`);
  for (const name of Object.keys(env).filter((each) => each.startsWith('ATLAS_PUBLIC_')).sort()) hash.update(`env\0${name}=${env[name]}\0`);
  return hash.digest('hex');
}

/** The browser builds this Playwright starts, by name and revision. */
function playwrightVersions(root) {
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const version = JSON.parse(read('node_modules/@playwright/test/package.json')).version;
  return `${version}\0${read(`node_modules/.pnpm/playwright-core@${version}/node_modules/playwright-core/browsers.json`)}`;
}

/**
 * What every key of one Playwright step shares, read once before and once after the run; null when
 * something the verdict depends on cannot be read.
 */
export function browserContext(step, {
  root = process.cwd(), snapshot, env = process.env, version = process.version, prepare = [],
  listening = listenerDirectory, versions = playwrightVersions, siteData = siteDataInputsDigest,
} = {}) {
  if (!snapshot || env.PLAYWRIGHT_PROBES) return null;
  try {
    const timed = timedSpecs(readFileSync(join(root, TIMED_LIST), 'utf8'));
    const served = servedApp(step, { root, snapshot, env, listening });
    const config = boundedClosure([CONFIG, STATIC_SERVER], { root, checkEscapes: false });
    if (!timed || !served || !config.bounded) return null;
    const read = (path) => readFileSync(join(root, path), 'utf8');
    const shared = [
      `kind\0browser\0${step.static}\0${step.flags.join(' ')}`, `prepare\0${prepare.join('\0')}`,
      `environment\0${environmentFingerprint(env, version)}`, `system\0${process.platform}\0${process.arch}\0${release()}`,
      `versions\0${versions(root)}`, `served\0${served}`, `site-data\0${siteData(root)}`, `generated\0${generatedFingerprint(root)}`,
      ...[...rootFiles(root), ...INSTALLED, ...config.files].map((path) => `${path}\0${snapshot.fileDigest(path)}`),
    ];
    return { root, snapshot, env, read, timed, shared, configFiles: config.files, units: step.units };
  } catch {
    return null;
  }
}

/** The programs one source starts: none, the `site-data` program, Git, or one this file does not know. */
function programsOf(text) {
  if (!/\bchild_process\b|\bspawnWithInput\b/.test(text)) return 'none';
  const programs = [...text.matchAll(PROGRAM_CALL)].map((match) => match[1].trim());
  const named = programs.filter((program) => /^["'`]/.test(program));
  if (programs.length > 0 && programs.every((program) => /^["']git["']$/.test(program))) return 'git';
  return named.length === 0 && text.includes('siteDataProgramPath') ? 'site-data' : 'unknown';
}

const samplesTime = (text) => READS_CLOCK.test(text) || SAMPLES_FRAMES.test(text) || TIMES_ITSELF.test(text);

/** The parts of one spec's key, or the `refusal` that leaves it without one (see the header). */
function specInputs(spec, context) {
  const { root, snapshot, env, read } = context;
  if (context.timed.has(spec)) return { refusal: `samples time (${TIMED_LIST})` };
  const own = boundedClosure([spec], { root, checkEscapes: false });
  if (!own.bounded) return { refusal: `imports a file that is not there (${spec})` };
  const files = new Set(own.files);
  const folders = new Set();
  const variables = new Set();
  let tree = false;
  let git = false;
  for (const file of new Set([...own.files, ...context.configFiles])) {
    if (!CODE.test(file) || SITE_DATA_READERS.has(file)) continue;
    const text = read(file).replace(COMMENT_LINE, '');
    if (file === spec ? samplesTime(text) : !file.startsWith('src/') && READS_CLOCK.test(text) && !PACING_HELPERS.includes(file)) {
      return { refusal: `samples time (${file})` };
    }
    for (const [, name] of text.matchAll(VARIABLE)) variables.add(name);
    if (context.configFiles.includes(file) || file.startsWith('src/')) continue;
    if (COMPUTED_IMPORT.test(text) || COMPUTED_VARIABLE.test(text)) return { refusal: `computes what it imports or which variable it reads (${file})` };
    const program = file === PROGRAM_STARTER ? 'none' : programsOf(text);
    if (program === 'unknown') return { refusal: `starts a program no key holds (${file})` };
    if (program === 'git') git = true;
    if (/\b(?:existsSync|access(?:Sync)?)\(/.test(text)) tree = true;
    const named = literalPaths(text, { file, snapshot });
    for (const path of named.files) files.add(path);
    for (const path of named.folders) folders.add(path);
  }
  const parts = [...files].sort().map((path) => `${path}\0${snapshot.fileDigest(path)}`);
  for (const path of [...folders].sort()) parts.push(`${path}\0${snapshot.folderDigest(path)}`);
  for (const name of [...variables].sort()) parts.push(`env\0${name}=${env[name] ?? ''}`);
  if (tree || git) parts.push(`tree\0${snapshot.tree}`);
  if (git) parts.push(`head\0${snapshot.head}`);
  return { parts, files, folders, tree, git };
}

/** Why `spec` has no key, with the file that decides it; null when it has one. */
export function specRefusal(spec, context) {
  try { return specInputs(spec, context).refusal ?? null; } catch { return `cannot be read (${spec})`; }
}

export function specKey(spec, context) {
  try {
    const inputs = specInputs(spec, context);
    if (inputs.refusal) return null;
    const hash = createHash('sha256');
    for (const part of [`spec\0${spec}`, ...context.shared, ...inputs.parts]) hash.update(`${part}\0\n`);
    return hash.digest('hex');
  } catch {
    return null;
  }
}

function* testsOf(suite) {
  for (const spec of suite.specs ?? []) yield* spec.tests ?? [];
  for (const inner of suite.suites ?? []) yield* testsOf(inner);
}

/**
 * Per-file outcomes from Playwright's JSON report; empty when it cannot be read or names an error
 * outside every file. A file passes when each of its tests ended as expected, and is `steady` when
 * at least one ran and none needed a second try. A requested file the report does not hold, or one
 * whose tests did not all run, has not passed.
 */
export function playwrightOutcomes(text, { units, root }) {
  let report;
  try { report = JSON.parse(text); } catch { return new Map(); }
  if (!Array.isArray(report?.suites) || typeof report.config?.rootDir !== 'string' || (report.errors ?? []).length > 0) return new Map();
  const outcomes = new Map(units.map((unit) => [unit, { passed: false, steady: false, seconds: 0 }]));
  for (const suite of report.suites) {
    const file = relative(resolve(root), resolve(report.config.rootDir, String(suite.file ?? ''))).split(sep).join('/');
    if (!outcomes.has(file)) continue;
    const tests = [...testsOf(suite)];
    const seen = outcomes.get(file);
    const results = tests.flatMap((test) => test.results ?? []);
    const ended = tests.length > 0 && tests.every((test) => (test.results ?? []).length > 0
      && (test.status === 'expected' || test.status === 'flaky' || (test.status === 'skipped' && test.expectedStatus === 'skipped')));
    const ran = tests.some((test) => test.status === 'expected');
    const first = tests.every((test) => test.status !== 'flaky' && test.results?.length === 1 && test.results[0].retry === 0);
    const before = seen.found ? seen : { passed: true, steady: true };
    outcomes.set(file, {
      found: true, passed: before.passed && ended, steady: before.steady && first && ran,
      seconds: seen.seconds + results.reduce((sum, result) => sum + (result.duration ?? 0), 0) / 1000,
    });
  }
  return outcomes;
}
