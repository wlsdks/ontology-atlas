/**
 * Whether `main` has to stay still for a release. Admission takes only a tag at `main`'s head,
 * GitHub refuses the release once `main` has other workflow files, and a release that has to be cut
 * again takes whatever `main` gained meanwhile. So from a version's merge until its release run
 * ends, nothing else merges; CI still runs. Cancelling that run gives the release up.
 */

const MINUTE = 60_000;
/** Release runs took 62 minutes at most over v2.10.12 to v2.11.2; an older unfinished one was left behind. */
const RUN_MINUTES = 120;
/** From a version's merge to its release run: tagging, then the dispatch. v2.11.1 took 9 minutes. */
const DISPATCH_MINUTES = 15;
const POLL_SECONDS = 60;

/**
 * Why `main` waits, or `null`. `runs` are the release runs, newest first; `bump` is the version
 * `main`'s newest commit set, with when it was made, or `null`.
 */
export function releaseHold({ runs, bump, now }) {
  const running = runs.find((run) => run.status !== 'completed' && now < run.createdMs + RUN_MINUTES * MINUTE);
  if (running) {
    return `${running.title} is running, so main stays still until it ends; CI goes on. `
      + `To give that release up: \`gh run cancel ${running.id}\``;
  }
  if (!bump || now >= bump.atMs + DISPATCH_MINUTES * MINUTE || runs.some((run) => run.createdMs >= bump.atMs)) return null;
  return `main was just set to version ${bump.version}; leaving it still ${DISPATCH_MINUTES} minutes for the release run to start`;
}

/** The version `main`'s newest commit set, or `null` when that commit kept the one before it. */
export function versionBump(git) {
  const versionAt = (ref) => {
    try {
      return JSON.parse(git.showFile(ref, 'package.json') ?? 'null')?.version ?? null;
    } catch {
      return null;
    }
  };
  const version = versionAt('origin/main');
  const before = versionAt('origin/main^1');
  const atMs = version && before && version !== before ? git.commitMs('origin/main') : null;
  return atMs === null ? null : { version, atMs };
}

/** The reason to wait now, or `null`. Runs nobody could read hold nothing, and say so. */
export function readReleaseHold(deps) {
  const runs = deps.gh.listReleaseRuns();
  if (!runs) {
    deps.error('warning: the release runs could not be read; landing as if no release were running');
    return null;
  }
  deps.git.fetch(['main']);
  return releaseHold({ runs, bump: versionBump(deps.git), now: deps.now() });
}

/** Wait, holding no lock, until `main` may move. `false` when the deadline came first. */
export function awaitRelease({ deps, deadline }) {
  let said = null;
  for (let hold = readReleaseHold(deps); hold; hold = readReleaseHold(deps)) {
    if (deps.now() >= deadline) return false;
    if (hold !== said) deps.log(hold);
    said = hold;
    deps.sleep(POLL_SECONDS);
  }
  if (said) deps.log('the release no longer needs main still; landing goes on');
  return true;
}
