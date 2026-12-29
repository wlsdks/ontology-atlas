/**
 * The order of a release as rules: what GitHub and Git say now leads to one next step. Cheap refusals
 * come first, then the preparation, then what cannot be taken back: the landing, the tag, the run.
 * `release.mjs` reads the facts and does the steps. Nothing is written down between them, so a command
 * that was stopped anywhere goes on from the same facts.
 */

const short = (sha) => String(sha).slice(0, 12);

/** A run's state in words: none, going, green or red. */
function runState(run) {
  if (!run) return "none";
  if (run.status !== "completed") return "going";
  return run.conclusion === "success" ? "green" : "red";
}

/** Whether this process prepared the commit, or the head whose files its merge holds unchanged. */
export const isPrepared = ({ commit, pull }, { prepared }) => Boolean(prepared) && (prepared === commit || (commit === pull?.mergeSha && prepared === pull.headSha));

const stop = (say) => ({ step: "stop", ok: false, say });

/** What a person does at the approval, which no command does for them. */
export function approvalText({ repo, tag, run, environmentId }) {
  const api = `repos/${repo}/actions/runs/${run.databaseId}/pending_deployments`;
  return [
    `The draft of ${tag} is ready and waits for a person. Nothing is public yet, and this command never approves.`,
    run.url,
    "",
    "Check first:",
    "  1. Every earlier job of that run is green.",
    "  2. The draft holds every file of macOS, Windows and Linux, each with its checksum:",
    `       gh release view ${tag} --repo ${repo}`,
    "  3. The app from this very draft was installed on a real Mac, opened a folder and was used:",
    `       gh release download ${tag} --repo ${repo} --pattern '*_aarch64.dmg*' --dir <an empty folder>`,
    "",
    "When something is wrong, do not approve. When all of it holds, approve:",
    `  gh api -X POST "${api}" \\`,
    `    -F "environment_ids[]=${environmentId}" -f state=approved \\`,
    '    -f comment="Approved by the agent on the owner\'s instruction: <what was checked>"',
    "",
    "Then run this again; it waits for the publication and finishes /download:",
    `  pnpm desktop:release -- --tag=${tag}`,
  ].join("\n");
}

function redRunText({ repo, tag, run, release }) {
  return [
    `The release run of ${tag} ended ${run.conclusion}: ${run.url}`,
    release === "published" ? `${tag} is public already, so read what failed after the publication before anything else.` : `${tag} is not public.`,
    "Read the failed job. When GitHub or a runner failed and not the release, run it again:",
    `  gh run rerun ${run.databaseId} --repo ${repo} --failed`,
    "and then this command. Any other cause is fixed on main and ships as the next version: the tag stays where it is.",
  ].join("\n");
}

function afterPublication(facts, done) {
  const { tag, run, factsPull, commit, repo } = facts;
  if (runState(run) === "going") return { step: "watch", why: `${tag} is public; its run still has jobs to finish` };
  if (runState(run) === "red") return stop(redRunText(facts));
  if (factsPull?.state === "OPEN") return { step: "landFacts", why: `landing #${factsPull.number}, which makes /download name ${tag}` };
  if (factsPull?.state === "CLOSED") {
    return stop(`${tag} is public, but #${factsPull.number}, which makes /download name it, was closed and not merged. Open it again (gh pr reopen ${factsPull.number} --repo ${repo}) and run this again.`);
  }
  if (factsPull?.state !== "MERGED" && !done.factsCurrent) return { step: "openFacts", why: `making /download name ${tag}` };
  if (done.audited !== commit) return { step: "audit", why: `reading what the release of ${tag} still lacks` };
  return { step: "stop", ok: true, say: `${tag} is released, and /download names it.` };
}

function afterTag(facts, done) {
  const { tag, commit, run, release, environmentId } = facts;
  if (runState(run) === "going") {
    return environmentId
      ? { step: "stop", ok: true, say: approvalText(facts) }
      : { step: "watch", why: `the release run of ${tag} is going: ${run.url}` };
  }
  if (runState(run) === "red") return stop(redRunText(facts));
  if (runState(run) === "green") return stop(`The release run of ${tag} is green, but GitHub shows no published release of ${tag}: ${run.url}`);
  if (release) return stop(`A ${release} release already holds ${tag}, and no run made it. The run would refuse it: look at it with gh release view ${tag} --repo ${facts.repo}`);
  if (facts.pull?.state === "OPEN") return stop(`${tag} names ${short(commit)}, but #${facts.pull.number} is not merged, so the release would refuse it. Land it (pnpm pr:land ${facts.pull.number}), then run this again.`);
  if (done.admitted !== commit) return { step: "admit", why: `asking whether the release would admit ${tag}` };
  if (!isPrepared(facts, done)) return { step: "prepare", ref: tag, why: `asking whether anything of ${tag} is not checked or not built yet` };
  return { step: "dispatch", why: `starting the release run of ${tag}` };
}

function beforeTag(facts, done) {
  const { ref, tag, commit, pull, branchHead } = facts;
  if (pull?.state === "MERGED") {
    if (branchHead && branchHead !== pull.headSha) {
      return stop(`${ref} moved to ${short(branchHead)} after #${pull.number} merged ${short(pull.headSha)}. Give the newer commits a pull request, or delete them from ${ref}, then run this again.`);
    }
    return done.proved === commit
      ? { step: "tag", why: `putting ${tag} on ${short(commit)}, which holds the prepared files` }
      : { step: "prove", why: `#${pull.number} merged ${short(pull.headSha)}; asking what the release will ask, before ${tag} is put there for good` };
  }
  if (pull?.state !== "OPEN") {
    return stop(`${ref} has no open pull request to land. Open one as a draft, then run this again:\n  gh pr create --draft --repo ${facts.repo} --head ${ref} --base main`);
  }
  if (done.checked !== commit) return { step: "check", why: `asking what could refuse ${tag} before anything is built` };
  if (done.prepared !== commit) {
    const moved = done.prepared ? `${ref} moved from the prepared ${short(done.prepared)} to ${short(commit)}, which nothing checked; ` : "";
    return { step: "prepare", ref, why: `${moved}preparing ${short(commit)}: every check and every file of the release` };
  }
  if (pull.headSha !== commit) return stop(`#${pull.number} ends at ${short(pull.headSha)} and ${ref} at ${short(commit)}. GitHub is still catching up: run this again.`);
  return { step: "land", why: `landing #${pull.number} at the prepared ${short(commit)}` };
}

/**
 * The one next step. `facts` is what GitHub and Git say; `done` names the commit each question was
 * already answered for in this process, and a new process asks again.
 */
export function nextStep(facts, done = {}) {
  const { ref, tag, commit, tagCommit, release } = facts;
  if (!commit) {
    return stop(ref ? `GitHub has no branch ${ref} and no pull request of it.` : `GitHub has no tag ${tag}. Name the version branch instead: pnpm desktop:release -- --ref=<version branch>`);
  }
  if (tagCommit && tagCommit !== commit) {
    return stop(`${tag} already names ${tagCommit}, not ${commit}. A pushed tag is never moved or deleted: give ${ref} the next version, or go on with the tagged commit: pnpm desktop:release -- --tag=${tag}`);
  }
  if (!tagCommit) return beforeTag(facts, done);
  return release === "published" ? afterPublication(facts, done) : afterTag(facts, done);
}

/** What a step that went well answers for its commit. */
const ANSWERS = { check: "checked", prepare: "prepared", prove: "proved", admit: "admitted", audit: "audited" };

/**
 * Reads, does the next step, and reads again until a rule says stop. A step answers nothing when it went
 * well, or `{ stop }` with the reason. The same step twice in a row would do it twice, so it stops.
 */
export function drive({ read, steps, log }) {
  const done = {};
  let last = "";
  for (;;) {
    const facts = read();
    const next = nextStep(facts, done);
    if (next.step === "stop") return next;
    const key = `${next.step} ${facts.commit}`;
    if (key === last && next.step !== "watch") {
      return stop(`GitHub does not show yet what the last step did (${next.why}). Run this again in a minute.`);
    }
    last = key;
    log(next.why);
    const outcome = steps[next.step]({ ...facts, ...next }, done);
    if (outcome?.stop) return stop(outcome.stop);
    if (outcome?.factsCurrent) done.factsCurrent = true;
    if (ANSWERS[next.step]) done[ANSWERS[next.step]] = facts.commit;
  }
}
