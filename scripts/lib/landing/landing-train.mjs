/**
 * The landing train's decisions, as pure functions.
 *
 * `scripts/landing/pr-land.mjs` and `scripts/lib/landing/pr-land/` own the input/output: `gh`, `git`, the clock and the lock. Everything that
 * decides something — which pull requests ride the next train, how a red train splits, whether a
 * pull request may skip the train, what integration merge metadata says, what a waiter's exit code is — lives
 * here, so it is tested from literals with no network at all. The header of `pr-land.mjs` carries
 * the measurements and the why.
 */

/** The label that is the queue. */
export const QUEUE_LABEL = 'landing-queue';

/** The largest train, and the size used while there is too little history to measure a red rate. */
export const DEFAULT_BATCH = 20;

/** The smallest adaptive train: below two, a train is a pull request with extra steps. */
export const MIN_BATCH = 2;

/** Decided trains (merged or closed red) needed before the measured red rate replaces the default. */
export const MIN_HISTORY = 8;

/** Recent train pull requests read to measure the red rate. One GraphQL page. */
export const TRAIN_HISTORY_LIMIT = 60;

/** The first words of the conductor's close comment on a red train (`settleHead` in `pr-land/train-steps.mjs`). */
export const RED_CLOSE_PREFIX = 'Red on ';

/** Train branches live under this prefix so a person reading the branch list knows what they are. */
const TRAIN_BRANCH_PREFIX = 'train/';

/**
 * Hidden markers in the conductor's comments. A waiter reads its outcome from them, because a
 * component a train landed is **closed**, not merged, and "closed" alone cannot tell landed from
 * abandoned.
 */
export const LANDED_MARKER = '<!-- landing-train:landed -->';
export const EJECTED_MARKER = '<!-- landing-train:ejected -->';

/** Reruns a train may spend on failures that are all in the flaky set before it splits or ejects. */
const FLAKY_RERUNS = 1;

/** Rebuilds a batch may spend because `main` moved into its files before it splits instead. */
export const MAX_REBUILDS = 2;

/** Consecutive empty rollups on a train pull request before the conductor asks GitHub again. */
export const EMPTY_BEFORE_REFIRE = 4;

const unique = (values) => [...new Set(values)];

export function intersect(left = [], right = []) {
  const other = new Set(right);
  return unique(left.filter((path) => other.has(path))).sort();
}

/**
 * The queue in arrival order.
 *
 * `nodes` are GraphQL pull-request nodes carrying their `LabeledEvent`s. A pull request's place is
 * the **latest** time the queue label was put on it: taking a pull request out and putting it back
 * moves it to the back, which is what re-queuing after an ejection should mean. A node with no
 * readable event still queues, after every dated one, by number.
 */
export function queueOrder(nodes = [], label = QUEUE_LABEL) {
  const rows = [];
  for (const node of nodes) {
    if (!node || typeof node.number !== 'number') continue;
    const events = node.timelineItems?.nodes ?? [];
    const stamps = events
      .filter((event) => event?.label?.name === label)
      .map((event) => Date.parse(event.createdAt ?? ''))
      .filter(Number.isFinite);
    const { timelineItems: _events, ...rest } = node;
    rows.push({ ...rest, queuedAt: stamps.length > 0 ? new Date(Math.max(...stamps)).toISOString() : null });
  }
  const rank = (row) => (row.queuedAt === null ? Number.POSITIVE_INFINITY : Date.parse(row.queuedAt));
  return rows.sort((a, b) => rank(a) - rank(b) || a.number - b.number);
}

/**
 * Which pull requests ride the next train.
 *
 * Pending halves of a split train go first, in the order the split produced them, so a bisect
 * finishes before new arrivals join. A half whose members all left the queue meanwhile (landed by
 * the fast path, closed, dequeued by hand) is dropped. Otherwise the train is the oldest
 * `batchSize` queued pull requests.
 */
export function nextTrain({ queue = [], splits = [], batchSize = DEFAULT_BATCH }) {
  const byNumber = new Map(queue.map((pr) => [pr.number, pr]));
  const remaining = [...splits];
  while (remaining.length > 0) {
    const half = remaining.shift().filter((number) => byNumber.has(number));
    if (half.length > 0) return { batch: half.map((number) => byNumber.get(number)), splits: remaining, source: 'split' };
  }
  return { batch: queue.slice(0, Math.max(1, batchSize)), splits: [], source: 'queue' };
}

// Adaptive batch size: a train of `n` is green with `(1 - p)^n` for a per-PR red rate `p`, and a red
// train bisects sequentially, so the default is the largest `n` green at least half the time on the measured `p`.

/** Pull requests a train carried, from its title: `land #1 #2 and 3 more` is five. */
export function trainSizeFromTitle(title) {
  const text = String(title ?? '');
  const listed = /^chore\((?:train|merge)\): (?:land )?((?:#\d+\s*)+)/.exec(text)?.[1] ?? text;
  const numbers = (listed.match(/#\d+/g) ?? []).length;
  const more = Number(/ and (\d+) more\s*$/.exec(text)?.[1] ?? 0);
  return numbers + more;
}

/**
 * Recent train pull requests as `{ number, size, red }` rows. Merged is green; closed with the
 * conductor's `Red on` comment is red. Everything else (open, timed out, rebuilt for drift,
 * discarded speculation, a refused merge) says nothing about the components and is left out.
 */
export function trainHistoryRows(prs = []) {
  const rows = [];
  for (const pr of prs ?? []) {
    if (!pr || !String(pr.headRefName ?? '').startsWith(TRAIN_BRANCH_PREFIX)) continue;
    const size = trainSizeFromTitle(pr.title);
    if (size < 1) continue;
    if (pr.state === 'MERGED') rows.push({ number: pr.number, size, red: false });
    else if (pr.state === 'CLOSED' && (pr.comments ?? []).some((c) => String(c?.body ?? '').startsWith(RED_CLOSE_PREFIX))) {
      rows.push({ number: pr.number, size, red: true });
    }
  }
  return rows;
}

/**
 * The per-PR red rate `p` that best explains the rows (maximum likelihood on a 0.05 % grid): a
 * green train of `n` has likelihood `(1 - p)^n`, a red one `1 - (1 - p)^n`. `0` with no red train.
 */
export function estimateRedRate(rows = []) {
  if (!rows.some((row) => row.red)) return 0;
  let best = { p: 0, ll: Number.NEGATIVE_INFINITY };
  for (let step = 1; step < 2000; step += 1) {
    const p = step / 2000;
    const keep = Math.log(1 - p);
    let ll = 0;
    for (const row of rows) ll += row.red ? Math.log(1 - Math.exp(row.size * keep)) : row.size * keep;
    if (ll > best.ll) best = { p, ll };
  }
  return best.p;
}

/**
 * The default train size: `floor(ln 0.5 / ln(1 - p))`, clamped to `[MIN_BATCH, DEFAULT_BATCH]`, so
 * a train is green at least about half the time. Fewer than `MIN_HISTORY` decided trains keep the
 * default. `reason` is the sentence the conductor prints.
 */
export function adaptiveBatch(rows = [], { max = DEFAULT_BATCH, min = MIN_BATCH, minHistory = MIN_HISTORY } = {}) {
  const red = rows.filter((row) => row.red).length;
  const counts = `${rows.length} recent train(s), ${red} red`;
  if (rows.length < minHistory) {
    return { size: max, p: null, reason: `${counts}; fewer than ${minHistory} to measure a red rate, so the default ${max}` };
  }
  const p = estimateRedRate(rows);
  const raw = p === 0 ? max : Math.floor(Math.log(0.5) / Math.log(1 - p));
  const size = Math.min(max, Math.max(min, raw));
  const greenShare = Math.round(100 * (1 - p) ** size);
  return {
    size,
    p,
    reason: `${counts}; about ${(100 * p).toFixed(1)} % of pull requests break a train, so a train of ${size} is green about ${greenShare} % of the time`,
  };
}

/** Trains in flight at once: one on `main`, one speculating on top of it. */
const MAX_IN_FLIGHT = 2;

/**
 * May the conductor cut a speculative train on top of `parent` now? Only while a slot is free,
 * the parent has an open pull request and a head, the parent has not already gone red, and the
 * last speculative cut on this parent did not come back empty.
 */
export function maySpeculate({ enabled = true, inFlight = 0, parent = null, blockedOn = null }) {
  if (!enabled || inFlight >= MAX_IN_FLIGHT || !parent) return false;
  if (!parent.pr || !parent.head) return false;
  if (parent.verdict && parent.verdict.kind !== 'green') return false;
  return blockedOn !== parent.pr;
}

/**
 * The split queue after the head train failed and its speculative trains were discarded.
 * Discarded trains that were split halves go back first, in order; the head's own halves
 * (`headSplits`) go in front of them, so a bisect still finishes before anything else runs.
 */
export function requeueAfterDiscard({ splits = [], headSplits = [], discarded = [] }) {
  const restored = discarded.filter((train) => train.source === 'split').map((train) => train.numbers);
  return [...headSplits, ...restored, ...splits];
}

/** Halve a train, first half the larger, keeping queue order. */
export function splitTrain(numbers) {
  const middle = Math.ceil(numbers.length / 2);
  return [numbers.slice(0, middle), numbers.slice(middle)].filter((half) => half.length > 0);
}

/**
 * What a red train does next. A train that has not spent its rerun and carries one pull request, or
 * whose failing contexts are all flaky, reruns only the failed jobs on the unchanged head: ejecting a
 * lone pull request costs its author a fix-and-requeue round. A run with jobs still going, only
 * cancelled contexts, or a refused rerun settles as red without one; a job no runner took never
 * reaches this plan until its own reruns run out (`cancelledRedVerdict`). For several components a bisect
 * over a flaky context costs `log2(n)` CI runs to learn nothing, so a named one reruns at every size.
 * More than one component: split into halves, run as successive trains. One component: eject it,
 * naming the contexts.
 */
export function redTrainPlan({ components, failed = [], flaky = [], reruns = 0, mayRerun = true }) {
  const names = unique(failed.map((check) => check.name));
  const flakySet = new Set(flaky);
  const lone = components.length === 1;
  if (mayRerun && names.length > 0 && (lone || names.every((name) => flakySet.has(name))) && reruns < FLAKY_RERUNS) {
    return { action: 'rerun', names };
  }
  if (components.length > 1) return { action: 'split', halves: splitTrain(components), names };
  return { action: 'eject', names };
}

/**
 * The train pull request's CI, one poll at a time.
 *
 * `checks` and `other` are `requiredCheckState` and `otherCheckState` from `pr-land/check-state.mjs` on the
 * train's rollup. A train pull request is opened ready, so its `opened` event is the CI request; the
 * conductor asks again (a draft toggle) only after `EMPTY_BEFORE_REFIRE` empty readings with
 * nothing in flight, once.
 */
export function trainCiStep({ checks, other, inFlight = false, emptyRollupObservations = 0, refires = 0 }) {
  if (checks.state === 'failed') return { action: 'red', failed: [...checks.failed, ...(other?.failed ?? [])] };
  if (checks.neverRan && !inFlight && emptyRollupObservations >= EMPTY_BEFORE_REFIRE && refires < 1) {
    return { action: 'refire' };
  }
  if (checks.state === 'waiting') return { action: 'wait' };
  if (other?.state === 'failed') return { action: 'red', failed: other.failed };
  if (other?.state === 'running') return { action: 'wait' };
  return { action: 'green' };
}

/**
 * Has `main` moved under this train since it was cut? `strict` is off, so a train merges onto
 * whatever `main` is now: safe only if `main` changed none of its files (`overlap`) and its delta
 * plans no full lanes (`full-plan`, from `mainPlan`), which every lane reads. Either rebuilds it.
 */
export function driftVerdict({ trainFiles, mainFiles, mainPlan }) {
  if (!Array.isArray(trainFiles) || !Array.isArray(mainFiles)) return { state: 'unknown', overlap: [] };
  const overlap = intersect(trainFiles, mainFiles);
  if (overlap.length > 0) return { state: 'overlap', overlap };
  if (mainFiles.length === 0) return { state: 'clear', overlap };
  if (!mainPlan) return { state: 'unknown', overlap };
  return mainPlan.full ? { state: 'full-plan', overlap, reason: mainPlan.reason } : { state: 'clear', overlap };
}

/**
 * Inputs every lane reads, whose reach no import graph names: a head behind `main` whose side or
 * `main`'s changed one takes the train. `package.json` counts unless only its `scripts` changed.
 */
const ROOT_INPUTS = [
  /^package\.json$/,
  /^pnpm-(?:lock|workspace)\.yaml$/,
  /^patches\//,
  /^tsconfig(?:\.[^/]+)?\.json$/,
  /^(?:vite|vitest|playwright)\.config\.ts$/,
  /^vitest\.setup\.ts$/,
  /^eslint\.config\.mjs$/,
  /^\.github\/(?:workflows|actions)\//,
  /^mcp\/package\.json$/,
  /^(?:\.nvmrc|rust-toolchain\.toml)$/,
  /^src-tauri\/Cargo\.(?:toml|lock)$/,
];

/** The root inputs among `files`. */
export function rootInputs(files = []) {
  return unique(files.filter((path) => ROOT_INPUTS.some((pattern) => pattern.test(path)))).sort();
}

/** Rust the import graph cannot follow: both sides changing it leaves the shared tests blind. */
const RUST = /^src-tauri\//;

/**
 * What the Rust programs reach that the import graph cannot see: the MCP program's TypeScript
 * clients and their tests, every test (contracts read Rust source as text, and Rust embeds test
 * fixtures and templates), and the docs vault that `vault:audit` checks with the MCP program. A
 * Rust change on one side and one of these on the other takes the train. A release's version bump
 * needs no exemption: it also changes `package.json`, a root input.
 */
const RUST_REACH = [
  /^mcp\//,
  /^tests\//,
  /^templates\//,
  /^scripts\/mcp\//,
  /^scripts\/lib\/mcp-test-rpc(?:\.test)?\.mjs$/,
  /^docs\/ontology\//,
];

/** Why Rust on one side or both leaves the shared tests blind, or `null`. */
function rustBlindSpot(prFiles, mainFiles) {
  const prRust = prFiles.find((path) => RUST.test(path));
  const mainRust = mainFiles.find((path) => RUST.test(path));
  if (prRust && mainRust) return 'both sides changed src-tauri/';
  const reaches = (files) => files.find((path) => RUST_REACH.some((pattern) => pattern.test(path)));
  const prReach = reaches(prFiles);
  const mainReach = reaches(mainFiles);
  if (mainRust && prReach) return `main changed ${mainRust} and it changed ${prReach}, which Rust or the MCP program it builds reaches`;
  if (prRust && mainReach) return `it changed ${prRust} and main changed ${mainReach}, which Rust or the MCP program it builds reaches`;
  return null;
}

/**
 * May this pull request merge now, without the lock?
 *
 * Every rule is evaluated and returned, so the caller prints which one qualified or disqualified
 * it. Inputs a caller could not read arrive as `null` and fail their rule; a guess is never a pass.
 *
 * - `ready-green`: every required context is green on its head and no unaccepted check is red
 *   or still running.
 * - `clean-merge`: `git merge-tree --write-tree origin/main <head>` is clean.
 * - `disjoint-from-main`: the files it changes do not intersect the files `main` changed since
 *   the merge base, so the merged tree differs from the tested one only in files it never touched.
 * - `no-overlapping-train`: the lock is free, or its train records a file set that does not
 *   intersect this one. A lock from an older `pr:land` records no file set and disqualifies.
 * - `not-full-plan`: `classify-change` does not plan the full lanes for it, and for a head behind
 *   `main` neither side changed a root input (`ROOT_INPUTS`; `mainRootInputs` is main's side). A
 *   full plan passes only when its own run covers the tree that lands: its head contains `main`,
 *   it is ready (`isDraft` false) with no required context skipped, and the lock is free.
 * - `shared-tests-pass`: its head contains today's `main`, so its own CI tested the tree that
 *   lands; or, behind `main`, no `src-tauri/` change on one side meets `src-tauri/` or what
 *   Rust reaches (`RUST_REACH`) on the other, and the unit, contract and `node --test`
 *   files the import graph says reach both its files and `main`'s pass on the trial-merged tree
 *   (`sharedTests`), with the type check when either side's TypeScript imports the other's
 *   files; an empty set passing. Until every other rule passes, the run is deferred: the row
 *   fails with `deferred`.
 */
export function fastPathEligibility({ checks, other, mergeClean, containsMain, isDraft, prFiles, mainFiles, lock, fullPlan, mainRootInputs = [], sharedTests = null }) {
  const rules = [];
  const add = (rule, ok, detail, extra = {}) => rules.push({ rule, ok, detail, ...extra });

  if (!checks) add('ready-green', false, 'the checks could not be read');
  else if (checks.state !== 'green') {
    const why = checks.state === 'failed'
      ? `${checks.failed.length} required context(s) failed`
      : `${checks.pending.length} required context(s) running, ${checks.unrun.length} not run (a draft runs none until it is marked ready)`;
    add('ready-green', false, why);
  } else if (other?.state === 'failed') add('ready-green', false, `unrequired check(s) red: ${other.failed.map((c) => c.name).join(', ')}`);
  else if (other?.state === 'running') add('ready-green', false, `unrequired check(s) still running: ${other.running.join(', ')}`);
  else add('ready-green', true, 'every required context is green on its head');

  if (mergeClean === null || mergeClean === undefined) add('clean-merge', false, 'the trial merge could not run');
  else add('clean-merge', mergeClean, mergeClean ? 'merges onto origin/main without conflict' : 'conflicts with origin/main');

  if (!Array.isArray(prFiles) || !Array.isArray(mainFiles)) add('disjoint-from-main', false, 'the changed files could not be read');
  else {
    const overlap = intersect(prFiles, mainFiles);
    add(
      'disjoint-from-main',
      overlap.length === 0,
      overlap.length === 0
        ? `main changed ${mainFiles.length} file(s) since the merge base, none of its ${prFiles.length}`
        : `main also changed ${overlap.slice(0, 3).join(', ')}${overlap.length > 3 ? ` and ${overlap.length - 3} more` : ''}`,
    );
  }

  add('no-overlapping-train', ...trainOverlapRule(lock, prFiles));

  add('not-full-plan', ...fullPlanRule({ fullPlan, containsMain, isDraft, checks, lock, prFiles, mainRootInputs }));

  add('shared-tests-pass', ...sharedTestsRule({ containsMain, prFiles, mainFiles, sharedTests }));

  return { eligible: rules.every((row) => row.ok), rules };
}

function fullPlanRule({ fullPlan, containsMain, isDraft, checks, lock, prFiles, mainRootInputs }) {
  if (fullPlan === null || fullPlan === undefined) return [false, 'the CI impact plan could not be built'];
  if (fullPlan.full) return fullPlanCoverage({ reason: fullPlan.reason, containsMain, isDraft, checks, lock });
  if (containsMain !== false) return [true, 'CI plans affected lanes only'];
  if (!Array.isArray(mainRootInputs)) return [false, 'the root inputs main changed could not be read'];
  const roots = [...rootInputs(prFiles ?? []), ...mainRootInputs];
  return roots.length === 0
    ? [true, 'CI plans affected lanes only, and neither side changed a root input']
    : [false, `its head is behind main and ${roots.slice(0, 3).join(', ')} changed, which every lane reads (merge origin/main into the branch to go direct)`];
}

/** A full plan goes direct only on its own run over the tree that lands, with no train to land under. */
function fullPlanCoverage({ reason, containsMain, isDraft, checks, lock }) {
  const full = `CI plans the full lanes (${reason})`;
  if (containsMain === false) return [false, `${full}, and its head is behind main`];
  if (containsMain !== true) return [false, `${full}, and whether its head contains main could not be read`];
  if (!checks) return [false, `${full}, and its checks could not be read`];
  if (isDraft === true) return [false, `${full}, and it is a draft, which runs nothing until it is marked ready; the train runs them once`];
  if (isDraft !== false) return [false, `${full}, and whether it is a draft could not be read`];
  // A ready head's run may not report a required context yet; a skipped one declined this head.
  if (checks.skipped.length > 0) return [false, `${full}, and its own run skipped this head; the train runs them once`];
  if (!lock || lock.state === 'unknown' || lock.state === 'unreadable') return [false, `${full}, and the landing lock could not be read`];
  if (lock.state !== 'free') return [false, `${full}, and a train is in flight or about to be cut`];
  return [true, `${full}, and its own run covers the tree that lands: its head contains main and no train is in flight`];
}

function sharedTestsRule({ containsMain, prFiles, mainFiles, sharedTests }) {
  if (containsMain === null || containsMain === undefined) return [false, 'whether its head contains origin/main could not be read'];
  if (containsMain) return [true, 'its head contains origin/main, so its own CI tested the tree that lands'];
  const rust = Array.isArray(prFiles) && Array.isArray(mainFiles) ? rustBlindSpot(prFiles, mainFiles) : null;
  if (rust) return [false, `its head is behind main and ${rust}; the import graph does not follow Rust (merge origin/main into the branch to go direct)`];
  if (!sharedTests) return [false, 'its head is behind main; the tests it shares with main run once every other rule passes', { deferred: true }];
  const since = sharedTests.since ? ` for what main changed since ${String(sharedTests.since).slice(0, 9)}` : '';
  if (sharedTests.state === 'empty') return [true, `its head is behind main, no test reaches both its files and main's${since} and no changed TypeScript imports the other side: nothing to run`];
  const ran = [
    sharedTests.count > 0 ? `${sharedTests.count} test file(s) reaching both sides` : null,
    sharedTests.typecheck ? `the type check (${sharedTests.typecheck})` : null,
  ].filter(Boolean).join(' and ') || '0 test file(s)';
  if (sharedTests.state === 'passed') return [true, `${ran}${since} pass on the trial merge: ${sharedTests.command}`];
  if (sharedTests.state === 'failed') return [false, `${ran}${since} fail on the trial merge: ${sharedTests.command} (${sharedTests.detail})`];
  return [false, `the tests it shares with main could not run: ${sharedTests.detail}`];
}

/** Every rule passes but the shared tests, which wait for exactly that. */
export function needsSharedTests(verdict) {
  return verdict.rules.some((row) => row.deferred) && verdict.rules.every((row) => row.ok || row.deferred);
}

function trainOverlapRule(lock, prFiles) {
  if (!lock || lock.state === 'unknown') return [false, 'the landing lock could not be read'];
  if (lock.state === 'free') return [true, 'no train is in flight'];
  if (lock.state === 'unreadable') return [false, 'the landing lock is unreadable'];
  const payload = lock.holder ?? {};
  if (!('train' in payload)) return [false, `PR #${payload.pr} is landing through an older pr:land that records no file set`];
  // `trains` lists every train in flight (the speculative one too); `train` alone is the older shape.
  const trains = Array.isArray(payload.trains) ? payload.trains : [payload.train].filter((t) => t !== null);
  if (trains.length === 0) return [true, 'the conductor is between trains'];
  if (trains.some((t) => !Array.isArray(t?.files))) return [false, 'a train is being assembled and its file set is not recorded yet'];
  if (!Array.isArray(prFiles)) return [false, 'this pull request\'s files could not be read'];
  const overlap = intersect(prFiles, trains.flatMap((t) => t.files));
  const subject = trains.length > 1 ? `the ${trains.length} trains in flight` : 'the train in flight';
  return overlap.length === 0
    ? [true, `${subject} touch${trains.length > 1 ? '' : 'es'} none of its files`]
    : [false, `${subject} also change${trains.length > 1 ? '' : 's'} ${overlap.slice(0, 3).join(', ')}`];
}

/**
 * Where `pnpm pr:land <n>` sends a pull request the fast path did not take at once.
 *
 * - `merge`: the fast path takes it now.
 * - `own-ci`: every rule but `ready-green` passes and its required contexts have not finished (a
 *   draft never ran them; a ready one is still running). Its own run is the evidence a train would
 *   buy, bought without the lock and alongside every other pull request's; it is judged again
 *   when the run ends.
 * - `red`: its own run failed a context that `tolerated` (`--flaky`, `--allow-failing`) does not
 *   name. A train would run the same change to the same verdict and eject it, so it goes back now.
 * - `train`: anything else. `blockers` names the rules that sent it there.
 */
export function landingRoute({ verdict, checks, other, tolerated = [] }) {
  if (verdict.eligible) return { route: 'merge', blockers: [] };
  const blockers = verdict.rules.filter((row) => !row.ok && !row.deferred && row.rule !== 'ready-green').map((row) => row.rule);
  if (blockers.length > 0) return { route: 'train', blockers };
  const failed = [...(checks?.failed ?? []), ...(other?.failed ?? [])];
  if (failed.length > 0) {
    const allowed = new Set(tolerated);
    return failed.every((check) => allowed.has(check.name))
      ? { route: 'train', blockers: ['ready-green'] }
      : { route: 'red', blockers: ['ready-green'], failed };
  }
  if (checks?.state === 'waiting' || other?.state === 'running') return { route: 'own-ci', blockers: [] };
  return { route: 'train', blockers: ['ready-green'] };
}

export function describeFastPath(verdict) {
  return verdict.rules.map((row) => `${row.ok ? 'pass' : 'FAIL'} ${row.rule}: ${row.detail}`);
}

/** `train/20260926T101530Z-1885`: sortable, collision-free per second and first component. */
export function trainBranchName(nowMs, firstNumber) {
  const stamp = new Date(nowMs).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return `${TRAIN_BRANCH_PREFIX}${stamp}-${firstNumber}`;
}

const TITLE_LIMIT = 100;
const clip = (text) => (text.length <= TITLE_LIMIT ? text : `${text.slice(0, TITLE_LIMIT - 1).trimEnd()}…`);

function numberList(prefix, numbers, suffix = '') {
  const full = `${prefix}${numbers.join(' ')}${suffix}`;
  if (full.length <= TITLE_LIMIT) return full;
  const kept = [];
  for (const number of numbers) {
    if (`${prefix}${[...kept, number].join(' ')} and ${numbers.length - kept.length - 1} more`.length > TITLE_LIMIT) break;
    kept.push(number);
  }
  return `${prefix}${kept.join(' ')} and ${numbers.length - kept.length} more`;
}

export function trainTitle(components) {
  const numbers = components.map((c) => `#${c.number}`);
  if (components.length === 1) return clip(`chore(merge): ${numbers[0]} — ${components[0].title ?? ''}`.trimEnd());
  return numberList('chore(merge): ', numbers);
}

export function mergeCommitTitle(components) {
  const numbers = components.map((c) => `#${c.number}`);
  const first = components[0]?.title ?? '';
  if (components.length === 1) return clip(`Merge ${numbers[0]}: ${first}`);
  return clip(`Merge ${numbers.join(' ')}: ${first} and ${components.length - 1} more`);
}

export function mergeCommitMessage(components) {
  return components.map((c) => `#${c.number} ${c.title ?? ''}`.trimEnd()).join('\n');
}

const componentLine = (c) => `- #${c.number} \`${c.headRefName}@${String(c.headRefOid ?? '').slice(0, 9)}\` ${c.title ?? ''}`.trimEnd();

export function trainBody({ components, base, onTopOf = null, notes = [] }) {
  const onto = onTopOf
    ? `onto train #${onTopOf} (\`${String(base).slice(0, 9)}\`), speculatively: it lands only after train #${onTopOf} lands, and is discarded if that one does not`
    : `onto \`main@${String(base).slice(0, 9)}\``;
  return [
    '## Summary',
    '',
    `A landing train: ${components.length} queued pull request(s) merged ${onto}, in queue order, behind one CI run. Opened by \`pnpm pr:land\`; do not push to it or merge it by hand.`,
    '',
    ...components.map(componentLine),
    '',
    '## Test plan',
    '',
    '- The required contexts on this pull request, once. Each component ran `pnpm checks:changed` on its own branch.',
    ...notes.map((note) => `- Not this train's gate: ${note}.`),
  ].join('\n');
}

/**
 * Contribution metadata for planning and integration merge messages: the trailers already in
 * original commits and each commit's own author. Original commit authors remain unchanged.
 * De-duplicated by e-mail, case-insensitively, first spelling wins.
 */
export function parseCoAuthors(logText) {
  const seen = new Map();
  for (const line of String(logText ?? '').split('\n')) {
    const match = /^\s*co-authored-by:\s*(.+?)\s*<([^>]+)>\s*$/i.exec(line);
    if (!match) continue;
    const email = match[2].trim().toLowerCase();
    if (!seen.has(email)) seen.set(email, `${match[1].trim()} <${match[2].trim()}>`);
  }
  return [...seen.values()];
}

/**
 * Metadata for a component integration merge: its title and number, an author hint for
 * planning, and co-author trailers. Original commits are retained unchanged in the train;
 * this message labels their merge instead of replacing their history.
 */
export function componentCommit({ component, coAuthors = [] }) {
  const parsed = coAuthors
    .map((trailer) => /^(.+?)\s*<([^>]+)>$/.exec(trailer))
    .filter(Boolean)
    .map(([, name, email]) => ({ name: name.trim(), email: email.trim() }));
  const author = parsed[0] ?? null;
  const others = parsed.slice(1).filter((who) => who.email.toLowerCase() !== author?.email.toLowerCase());
  const title = `${String(component.title ?? '').trim() || `Pull request #${component.number}`} (#${component.number})`;
  const trailers = others.map((who) => `Co-authored-by: ${who.name} <${who.email}>`);
  return { message: trailers.length > 0 ? `${title}\n\n${trailers.join('\n')}` : title, author };
}

export function landedComment({ trainNumber, trainUrl, sha, branchKept = false }) {
  return [
    LANDED_MARKER,
    `Landed in \`main\` through train #${trainNumber} (${trainUrl}) at \`${String(sha).slice(0, 9)}\`.`,
    branchKept
      ? 'The branch moved after the train took it, so it was kept: commits after that sha did **not** land. Open a new pull request for them.'
      : 'The branch was deleted because `main` provably contains it.',
  ].join('\n');
}

export function conflictComment({ ahead = [] }) {
  const context = ahead.length > 0
    ? `onto \`main\` plus ${ahead.map((c) => `#${c.number}`).join(' ')}, which are ahead of it in this train`
    : 'onto `main`';
  return [
    EJECTED_MARKER,
    `Taken out of the landing queue: it conflicts when merged ${context}. Only its author can resolve that:`,
    '',
    '```bash',
    'git fetch origin && git merge origin/main   # after the pull requests ahead of it have landed',
    '# resolve, commit, push; then:',
    'pnpm pr:land <number>',
    '```',
    '',
    'Generated docs-vault JSON, the changelog and the ledger are never resolved by hand: `pnpm docs-vault:resolve-conflicts -- --dry-run`, then the write command.',
  ].join('\n');
}

export function ejectComment({ reason, failed = [], trainNumber = null, next = 'Fix it, push, then `pnpm pr:land <number>` again.' }) {
  const lines = [EJECTED_MARKER, `Taken out of the landing queue${trainNumber ? ` after train #${trainNumber}` : ''}: ${reason}`];
  for (const check of failed) lines.push(`- ${check.name} ${check.conclusion ?? ''} ${check.url ?? ''}`.trimEnd());
  lines.push('', next);
  return lines.join('\n');
}

/**
 * What happened to a queued pull request, read from GitHub alone.
 *
 * `comments` count only when they are newer than `sinceIso`, the moment this waiter queued it, so
 * an ejection from an earlier attempt is not mistaken for this one's.
 */
export function waiterOutcome({ pr, comments = [], sinceIso = null, label = QUEUE_LABEL }) {
  if (!pr) return { state: 'unknown', exitCode: null };
  if (pr.state === 'MERGED') return { state: 'merged', exitCode: 0 };
  const since = sinceIso ? Date.parse(sinceIso) : Number.NEGATIVE_INFINITY;
  const recent = comments.filter((c) => !Number.isFinite(Date.parse(c?.createdAt ?? '')) || Date.parse(c.createdAt) >= since);
  const last = (marker) => [...recent].reverse().find((c) => String(c?.body ?? '').includes(marker)) ?? null;
  if (pr.state === 'CLOSED') {
    const landed = last(LANDED_MARKER);
    return landed ? { state: 'landed', exitCode: 0, comment: landed } : { state: 'closed', exitCode: 1 };
  }
  const queued = (pr.labels ?? []).some((l) => (l?.name ?? l) === label);
  if (queued) return { state: 'queued', exitCode: null };
  const ejected = last(EJECTED_MARKER);
  return ejected ? { state: 'ejected', exitCode: 1, comment: ejected } : { state: 'dequeued', exitCode: 1 };
}

/**
 * How long a waiter sleeps between reads.
 *
 * A waiter's poll costs one GraphQL read and two REST reads (the lock), and a burst of 400 queued
 * pull requests shares a 5,000-per-hour REST budget per account. The front of the queue polls
 * every 30 seconds; the back backs off to five minutes, which is still well inside a train's
 * 20-minute CI run.
 */
export function waiterPollSeconds(position, batchSize = DEFAULT_BATCH) {
  if (!Number.isFinite(position) || position <= batchSize) return 30;
  return Math.min(300, 30 + 10 * (position - batchSize));
}

/** Workflow run ids named by failing checks' URLs, for `gh run rerun <id> --failed`. */
export function runIdsFromChecks(failed = []) {
  return unique(
    failed
      .map((check) => /\/actions\/runs\/(\d+)/.exec(check?.url ?? '')?.[1])
      .filter(Boolean),
  );
}

export function describeTrain(train, nowMs) {
  if (!train) return 'between trains';
  const started = Date.parse(train.startedAt ?? '');
  const age = Number.isFinite(started) ? `, ${Math.max(0, Math.round((nowMs - started) / 60_000))} min` : '';
  const numbers = (train.components ?? []).map((n) => `#${n}`).join(' ');
  const onTop = train.onTopOf ? ` on top of train #${train.onTopOf}` : '';
  return `${train.pr ? `train #${train.pr}` : `train ${train.branch ?? '(assembling)'}`}${onTop} carrying ${numbers || 'nothing yet'}${age}`;
}

/** Every train in a lock payload: `trains` when the conductor speculates, else the single `train`. */
export function describeTrains(payload, nowMs) {
  const trains = Array.isArray(payload?.trains) ? payload.trains : [payload?.train ?? null];
  if (trains.length === 0 || trains[0] === null) return describeTrain(null, nowMs);
  return trains.map((train) => describeTrain(train, nowMs)).join('; ');
}
