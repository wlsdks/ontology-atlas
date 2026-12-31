/**
 * The GitHub side of `deps`, over the `gh` CLI, and what a `gh` reply means. Everything a
 * landing does reaches `gh`, `git` and the clock through `deps`, so tests drive it against a fake.
 */

import { execFileSync } from 'node:child_process';

import { MAIN_EVENT } from '../../../ci/plan-base.mjs';
import { FAILING_SPEC_TITLE } from '../../../ci/run-playwright-ci.mjs';
import { SYSTEMS_OF_MAIN, WHOLE_RUN_EVENTS, speaksFor } from '../../../desktop/whole-rust-run.mjs';
import { NO_FULL_RUN, NO_RUN, WHOLE_RUN_TITLE, fullBrowserRunKind, holdingRun, unrunJobs } from './main-health.mjs';
import { neverAcquiredRunner, readsOtherJobs } from './workflow-runs.mjs';

const MAIN_FULL_RUN_CANDIDATES = 5;
/** How many green Rust runs that left jobs out are read, about a second each, before a whole one is called missing. */
const PARTIAL_RUST_RUNS = 2;
/** A run that executed nothing finishes in about 45 s; any run that ran the suite takes 5 minutes or more. */
const MAIN_FULL_RUN_MIN_MS = 2 * 60_000;

function describeReadFailure(output) {
  const text = String(output ?? '');
  if (/rate limit exceeded/i.test(text)) {
    return {
      reason: 'rate-limited',
      detail: 'the shared GitHub REST quota is exhausted (`gh api rate_limit` says when it returns)',
    };
  }
  const first = text.trim().split('\n').find((line) => line.trim().length > 0) ?? '';
  return { reason: 'unreachable', detail: first.trim() || 'the request failed without a message' };
}

/**
 * `{ value }` when the repository answered — including the 404 that means 「there is no such
 * ref」, which arrives as a null value — or `{ failure }` when the request did not happen at all.
 */
export function readOutcome(out) {
  if (typeof out === 'string') {
    try {
      return { value: JSON.parse(out), failure: null };
    } catch {
      return { value: null, failure: { reason: 'unreadable', detail: 'the reply was not JSON' } };
    }
  }
  const text = String(out?.output ?? '');
  if (/HTTP 404|Not Found/i.test(text)) return { value: null, failure: null };
  return { value: null, failure: describeReadFailure(text) };
}

/**
 * The protection's own list, or `null` when the question could not be asked. A 404 here is not an
 * answer: the endpoint answers a caller without admin rights much as it answers a branch with no
 * rule, and 「main declares no required status checks」 is the one sentence that invites a person
 * to go and weaken branch protection.
 */
export function protectionFrom(read) {
  if (read.failure) return { contexts: null, failure: read.failure };
  if (!read.value) {
    return {
      contexts: null,
      failure: { reason: 'unreadable', detail: "main's protection returned no body; 「no rule」 and 「not allowed to look」 read alike here" },
    };
  }
  return { contexts: Array.isArray(read.value.contexts) ? read.value.contexts : [], failure: null };
}

export function ghRun(args, { allowFailure = false } = {}) {
  try {
    // `stdio` is explicit: a tolerated 404 printing `gh: Not Found` reads as a failure mid-run.
    return execFileSync('gh', args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (allowFailure) return { failed: true, output: `${error.stderr ?? ''}${error.stdout ?? ''}` };
    const detail = `${error.stderr ?? ''}${error.stdout ?? ''}`.trim();
    throw new Error(`gh ${args.slice(0, 3).join(' ')} failed: ${detail || error.message}`);
  }
}

const DROPPED = /dial tcp|timed? ?out|connection re(?:set|fused)|no such host|unexpected EOF|TLS handshake|HTTP 50[234]/i;
const SECONDS_BEFORE_ASKING_AGAIN = [5, 15, 30, 60];

export function sleepBlocking(seconds) {
  // A landing does one thing after another, so its waits block; a signal still ends the process.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.round(seconds * 1000));
}

function throughDrops(ask, sleep) {
  for (const seconds of SECONDS_BEFORE_ASKING_AGAIN) {
    try {
      return ask();
    } catch (error) {
      if (!DROPPED.test(error.message)) throw error;
      sleep(seconds);
    }
  }
  return ask();
}

const PR_FIELDS = [
  'number',
  'state',
  'title',
  'body',
  'url',
  'isDraft',
  'mergeable',
  'mergeStateStatus',
  'headRefName',
  'headRefOid',
  'baseRefName',
  'isCrossRepository',
  'statusCheckRollup',
].join(',');

const RED = new Set(['failure', 'timed_out', 'startup_failure']);

/** When main turned red: the end of the oldest red run since the last green one, `rows` being newest first. */
function redSince(rows) {
  const red = untilGreen(rows).filter((row) => RED.has(row.conclusion)).at(-1);
  return red && (red.updatedAt ?? red.createdAt);
}

/** `rows` up to and with the first green one; what lies behind it says nothing about main now. */
function untilGreen(rows) {
  const read = [];
  for (const row of rows) {
    read.push(row);
    if (row.conclusion === 'success') break;
  }
  return read;
}

/** The GitHub side of `deps`, over the `gh` CLI. */
export function createGithub(slug, run = ghRun, sleep = sleepBlocking) {
  const read = (args) => readOutcome(run(args, { allowFailure: true }));
  /** For a request that only reads: a wait of half an hour outlives a connection that drops for a minute. */
  const json = (args) => {
    const out = throughDrops(() => run(args), sleep);
    try {
      return JSON.parse(out);
    } catch {
      throw new Error(`gh ${args.slice(0, 3).join(' ')} did not return JSON`);
    }
  };
  const ok = (args) => typeof run(args, { allowFailure: true }) === 'string';
  /**
   * A workflow run's jobs on its latest attempt, or on every one of them, each step list counted, for
   * telling a job no runner took from one that ran, with the steps it stopped at; `null` when
   * unreadable or longer than the page.
   */
  const listRunJobs = (runId, { everyAttempt = false } = {}) => {
    const jobs = read(['api', `repos/${slug}/actions/runs/${runId}/jobs?filter=${everyAttempt ? 'all' : 'latest'}&per_page=100`,
      '--jq', 'if .total_count > (.jobs | length) then null else [.jobs[] | {id, name, status, conclusion, runner_name, run_attempt, started_at, completed_at, steps: ((.steps // []) | length), stopped_steps: [(.steps // [])[] | select(.conclusion == "failure" or .conclusion == "cancelled" or .conclusion == "timed_out") | .name]}] end']);
    return Array.isArray(jobs.value) ? jobs.value : null;
  };
  /**
   * A red run on main with `unrunJobs` when jobs no runner took are all its red. Any other red run
   * carries its `failedJobs`; one whose jobs cannot be read carries neither.
   */
  const withUnrunJobs = (red) => {
    const jobs = Number.isSafeInteger(red.databaseId) ? listRunJobs(red.databaseId) : null;
    if (!jobs) return red;
    const unrun = unrunJobs({ jobs });
    if (unrun !== null) return { ...red, unrunJobs: unrun };
    const failed = jobs.filter((job) => !['success', 'skipped'].includes(job.conclusion) && !neverAcquiredRunner(job) && !readsOtherJobs(job));
    return { ...red, failedJobs: failed.map((job) => job.name) };
  };

  /** Whether a person cancelled the run of this job; a job cut off by its time limit or a lost runner says otherwise. */
  const cancelledByPerson = (jobId) => {
    const messages = read(['api', `repos/${slug}/check-runs/${jobId}/annotations`, '--jq', '[.[].message]']).value;
    return Array.isArray(messages) && messages.some((message) => /^The run was canceled by @/.test(message));
  };

  /**
   * Whether a scheduled run ended `cancelled` because a job that was running reached its time limit.
   * Nothing cancels a running scheduled run; one still waiting gives way to the next and ran no step.
   */
  const wasCutOff = (row) => row.event === 'schedule'
    && (listRunJobs(row.databaseId) ?? []).some((job) => job.conclusion === 'cancelled' && !neverAcquiredRunner(job));

  /**
   * `rows` without the green runs that left a job of a whole Rust run out. It reads a run's jobs only
   * when the caller gets that far, and throws when they cannot be read.
   */
  function* wholeRustRuns(rows) {
    const jobsOf = (id) => {
      const out = run(['api', `repos/${slug}/actions/runs/${id}/jobs?per_page=100`], { allowFailure: true });
      if (typeof out !== 'string') throw new Error(`the jobs of run ${id} could not be read`);
      return JSON.parse(out).jobs ?? [];
    };
    let partial = 0;
    for (const row of rows) {
      if (speaksFor(row, jobsOf, SYSTEMS_OF_MAIN)) yield row;
      else if ((partial += 1) >= PARTIAL_RUST_RUNS) return;
    }
  }

  /** Whether main's commit `newer` is `older` or a later one; false when GitHub cannot tell. */
  const contains = (older, newer) => Boolean(older) && (older === newer
    || read(['api', `repos/${slug}/compare/${older}...${newer}?per_page=1`, '--jq', '{status}']).value?.status === 'ahead');

  /** The titles of the pull requests merged after `from` up to `to`, oldest first; `null` when unreadable. */
  const mergedBetween = (from, to) => {
    const titles = run(['api', '--paginate', `repos/${slug}/compare/${from}...${to}?per_page=100`,
      '--jq', '.commits[].commit.message | split("\n")[0]'], { allowFailure: true });
    return typeof titles === 'string' ? titles.split('\n').filter((title) => /\(#\d+\)$/.test(title)) : null;
  };

  return {
    slug,
    readPr: (number) => json(['pr', 'view', String(number), '--json', PR_FIELDS]),
    readRequiredContexts: () => protectionFrom(read(['api', `repos/${slug}/branches/main/protection/required_status_checks`])),
    readChangedFiles: (number) => {
      const out = run(['api', '--paginate', `repos/${slug}/pulls/${number}/files`, '--jq', '.[].filename'], { allowFailure: true });
      return typeof out === 'string' ? out.split('\n').filter(Boolean) : null;
    },
    /**
     * The newest verdict of a check on main, among runs of the events it names. A run may be
     * cancelled, so the verdict can sit behind a cancelled one. With `fullBrowser`, a run counts
     * only by what its shards uploaded (`fullBrowserRunKind`), and a red one carries the spec files
     * its shards annotated as failing. Any other red run carries the jobs it never ran (`withUnrunJobs`), and
     * with `wholeRustRun` also what merged since the last green one. With `holdsMerges`, the run that says whether main holds merges (`holdingRun`).
     */
    readMainRun: (workflow, events, { fullBrowser = false, wholeRustRun = false, holdsMerges = false } = {}) => {
      // `gh run list` filters by one event at most, so several are read unfiltered and kept here.
      const eventFilter = events.length === 1 ? ['--event', events[0]] : [];
      // A release dispatches its whole browser run on its tag, whose commit was main's head, so the
      // browser read keeps main and release-tag runs; every other check reads main alone.
      const branchFilter = fullBrowser ? [] : ['--branch', 'main'];
      const out = run(['run', 'list', '--workflow', workflow, ...eventFilter, ...branchFilter,
        // Other branches' dispatches share the browser page now that it is filtered here, not by GitHub.
        // Several events are filtered here too, and the runs of pull requests crowd a short page.
        '--limit', fullBrowser || events.length > 1 ? '100' : '30',
        '--json', fullBrowser ? 'conclusion,createdAt,updatedAt,url,databaseId,event,displayTitle,headBranch,headSha' : 'conclusion,createdAt,updatedAt,attempt,url,databaseId,event,displayTitle,headSha'], { allowFailure: true });
      if (typeof out !== 'string') return null;
      let rows;
      try {
        rows = JSON.parse(out).filter((row) => events.includes(row.event)
          && (!fullBrowser || row.headBranch === 'main' || /^v\d+\.\d+\.\d+(-beta\.\d+)?$/.test(row.headBranch ?? '')));
      } catch {
        return null;
      }
      if (holdsMerges) {
        const run = holdingRun({ rows, jobsOf: listRunJobs, cancelledByPerson, contains });
        return !run || run.conclusion === 'success' || run.failedJobs ? run : withUnrunJobs({ ...run, conclusion: 'failure' });
      }
      if (!fullBrowser) {
        if (wholeRustRun) {
          try {
            rows = untilGreen(wholeRustRuns(rows));
          } catch {
            return null;
          }
        }
        const newest = rows.find((row) => row.conclusion && (row.conclusion !== 'cancelled' || (wholeRustRun && wasCutOff(row)))) ?? null;
        if (!newest) return { conclusion: NO_RUN };
        if (!['failure', 'timed_out', 'startup_failure', 'cancelled'].includes(newest?.conclusion)) return newest;
        const red = withUnrunJobs({ ...newest, conclusion: 'failure' });
        if (!wholeRustRun || red.unrunJobs) return red;
        const lastGreen = rows.find((row) => row.conclusion === 'success')?.headSha ?? null;
        return { ...red, redSince: redSince(rows) ?? newest.updatedAt ?? newest.createdAt, lastGreen, merges: lastGreen && mergedBetween(lastGreen, red.headSha) };
      }
      const finished = rows.filter((row) => ['success', 'failure'].includes(row.conclusion) && Number.isSafeInteger(row.databaseId)
        // Read artifacts only for a run long enough to have run specs, or one that went red.
        && (row.conclusion === 'failure' || Date.parse(row.updatedAt) - Date.parse(row.createdAt) >= MAIN_FULL_RUN_MIN_MS));
      for (const candidate of finished.slice(0, MAIN_FULL_RUN_CANDIDATES)) {
        // The title marks a whole run for good; artifacts, kept one day here, decide only untitled runs.
        if (candidate.displayTitle !== WHOLE_RUN_TITLE) {
          const names = run(['api', `repos/${slug}/actions/runs/${candidate.databaseId}/artifacts?per_page=100`,
            '--jq', '.artifacts[].name'], { allowFailure: true });
          if (typeof names !== 'string') return null;
          if (fullBrowserRunKind(candidate.conclusion, names.split('\n')) !== 'full') continue;
        }
        const result = { conclusion: candidate.conclusion, createdAt: candidate.createdAt, url: candidate.url, ...(candidate.headSha ? { headSha: candidate.headSha } : {}) };
        if (candidate.conclusion !== 'failure') return result;
        // Only a title tells an older run whole without a read of its artifacts.
        const older = finished.slice(finished.indexOf(candidate) + 1).filter((row) => row.displayTitle === WHOLE_RUN_TITLE);
        const jobs = run(['api', `repos/${slug}/actions/runs/${candidate.databaseId}/jobs?per_page=100`,
          '--jq', '.jobs[] | select(.conclusion == "failure") | .id'], { allowFailure: true });
        const failingSpecs = new Set();
        for (const id of (typeof jobs === 'string' ? jobs.split('\n').filter((line) => /^\d+$/.test(line)) : []).slice(0, 10)) {
          const paths = run(['api', `repos/${slug}/check-runs/${id}/annotations`,
            '--jq', `.[] | select(.title == "${FAILING_SPEC_TITLE}") | .path`], { allowFailure: true });
          for (const path of typeof paths === 'string' ? paths.split('\n') : []) {
            if (/^tests\/e2e\/[\w./-]+\.spec\.ts$/.test(path)) failingSpecs.add(path);
          }
        }
        return { ...result, redSince: redSince([candidate, ...older]), failingSpecs: [...failingSpecs].sort() };
      }
      // Runs exist but none of the latest ran the whole suite: say so rather than look green.
      const newest = rows.find((row) => row.conclusion && row.conclusion !== 'cancelled');
      const examined = rows.filter((row) => row.conclusion && row.conclusion !== 'cancelled').length;
      return newest ? { conclusion: NO_FULL_RUN, createdAt: newest.createdAt, url: newest.url, examined } : null;
    },
    /** Merge exactly the head CI measured, with a merge commit, which keeps the original history. */
    mergePr: (number, { sha, title }) => {
      const result = run(['api', '-X', 'PUT', `repos/${slug}/pulls/${number}/merge`, '-f', 'merge_method=merge', '-f', `sha=${sha}`, '-f', `commit_title=${title}`], { allowFailure: true });
      if (typeof result !== 'string') return { ok: false, detail: String(result.output ?? '').trim() };
      try {
        return { ok: JSON.parse(result).merged === true, detail: result.trim() };
      } catch {
        return { ok: false, detail: result.trim() };
      }
    },
    markReady: (number) => ok(['pr', 'ready', String(number)]),
    markDraft: (number) => ok(['pr', 'ready', String(number), '--undo']),
    rerunFailed: (runId) => ok(['run', 'rerun', String(runId), '--failed']),
    /** Whether a whole browser run on main is queued or running; `null` when unreadable. */
    wholeBrowserRunInFlight: () => {
      const out = run(['run', 'list', '--workflow', 'e2e.yml', '--branch', 'main', '--limit', '20', '--json', 'status,displayTitle'], { allowFailure: true });
      if (typeof out !== 'string') return null;
      try {
        return JSON.parse(out).some((row) => row.status !== 'completed' && row.displayTitle === WHOLE_RUN_TITLE);
      } catch {
        return null;
      }
    },
    /** Dispatches a whole browser run on main; false when GitHub refused it. */
    startWholeBrowserRun: () => typeof run(['workflow', 'run', 'e2e.yml', '--ref', 'main'], { allowFailure: true }) === 'string',
    /** When main's newest whole Rust run started, in ms; 0 when none is listed, `null` when unreadable. */
    newestWholeRustRunStart: () => {
      const starts = WHOLE_RUN_EVENTS.map((event) => {
        const out = run(['run', 'list', '--workflow', 'windows-beta-check.yml', '--branch', 'main', '--event', event, '--limit', '10', '--json', 'databaseId,event,displayTitle,conclusion,createdAt'], { allowFailure: true });
        if (typeof out !== 'string') return null;
        try {
          const { value } = wholeRustRuns(JSON.parse(out)).next();
          return value ? Date.parse(value.createdAt) : 0;
        } catch {
          return null;
        }
      });
      return starts.includes(null) ? null : Math.max(...starts);
    },
    /** Main's newest own run of `workflow`, a check that holds merges, that was not cancelled: when it started, in ms, and its commit; `startedAt` 0 when none is listed, `null` when unreadable. */
    newestMainChecks: (workflow = 'checks.yml') => {
      const out = run(['run', 'list', '--workflow', workflow, '--branch', 'main', '--event', MAIN_EVENT, '--limit', '20', '--json', 'conclusion,createdAt,headSha'], { allowFailure: true });
      if (typeof out !== 'string') return null;
      try {
        const newest = JSON.parse(out).find((row) => row.conclusion !== 'cancelled');
        return newest ? { startedAt: Date.parse(newest.createdAt), headSha: newest.headSha } : { startedAt: 0, headSha: null };
      } catch {
        return null;
      }
    },
    /** Main's head on GitHub and when it was merged, in ms; `null` when unreadable. */
    readMainHead: () => {
      const head = read(['api', `repos/${slug}/commits/main`, '--jq', '{sha, at: .commit.committer.date}']).value;
      return head?.sha ? { sha: head.sha, at: Date.parse(head.at) } : null;
    },
    /** Dispatches `workflow` on main with these `name=value` inputs; false when GitHub refused it. */
    startOnMain: (workflow, inputs = []) => ok(['workflow', 'run', workflow, '--ref', 'main', ...inputs.flatMap((input) => ['-f', input])]),
    /** Every workflow run for one head sha, or `null` when unreadable. */
    listWorkflowRuns: (sha) => {
      const runs = read(['api', `repos/${slug}/actions/runs?head_sha=${sha}&per_page=100`,
        '--jq', '[.workflow_runs[] | {id, name, path, status, conclusion, url: .html_url}]']);
      return Array.isArray(runs.value) ? runs.value : null;
    },
    /** How many jobs a workflow run has; `null` when unreadable. */
    countRunJobs: (runId) => {
      const count = read(['api', `repos/${slug}/actions/runs/${runId}/jobs?per_page=1`, '--jq', '.total_count']);
      return Number.isInteger(count.value) ? count.value : null;
    },
    listRunJobs,
    /** Which attempt a workflow run is on: 1 until someone reran it. `null` when unreadable. */
    readRunAttempt: (runId) => {
      const run = read(['api', `repos/${slug}/actions/runs/${runId}`]);
      return Number.isInteger(run.value?.run_attempt) ? run.value.run_attempt : null;
    },
  };
}
