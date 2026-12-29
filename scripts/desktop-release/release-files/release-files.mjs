/**
 * What makes a file built before the tag the file this release may ship. `find-release-files.mjs`
 * asks it of a run, `take-release-files.mjs` asks it again of the run and of every file.
 *
 * The argument: the two build workflows take no input, so their commit alone decides their files. A
 * later commit that changed only tests no shipped file is built from (`later-changes.mjs`) left every
 * input as it was, this workflow, the toolchain pin and the lock files included. GitHub signs, in
 * each file's attestation, the workflow, commit, trigger, runner and run that built it; no step of
 * that run can change those fields, so a file from any other run, branch or workflow is refused.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { LINUX_UPDATER_PACKAGES } from "../build-updater-manifest.mjs";
import { isBetweenAttempts } from "../../ci/rerun-lost-jobs.mjs";
import { UNTOUCHED_BY, laterChangeProblems } from "../later-changes.mjs";
import { MACOS_RELEASE_FILES_WORKFLOW_PATH, RELEASE_FILES_WORKFLOW_PATH } from "../../lib/release-workflows.mjs";
import { windowsInstallerName } from "../../download/stage-windows-release-assets.mjs";

/** Each artifact of a release and the exact files it holds for `version`. */
export function expectedReleaseFiles(version) {
  const installer = windowsInstallerName(version);
  return {
    "release-files-macos": ["macos-unsigned.tar"],
    "release-files-linux": Object.values(LINUX_UPDATER_PACKAGES).map(({ nameFor }) => nameFor(version)),
    "release-files-windows": [installer, `${installer}.sha256`],
    "release-files-mcp-linux-x64": ["ontology-atlas-mcp-x86_64-unknown-linux-musl"],
    "release-files-mcp-linux-arm64": ["ontology-atlas-mcp-aarch64-unknown-linux-musl"],
    "release-files-mcp-macos-x64": ["ontology-atlas-mcp-x86_64-apple-darwin"],
    "release-files-mcp-windows-x64": ["ontology-atlas-mcp-x86_64-pc-windows-msvc.exe"],
  };
}

/**
 * The two builds, and what each of their jobs reports: the output that holds its digest lines and the
 * artifacts whose files they must name. The contract on the two workflows holds that each job uploads
 * these artifacts and no other.
 */
export const BUILDS = Object.freeze({
  windowsAndLinux: {
    path: RELEASE_FILES_WORKFLOW_PATH,
    file: path.basename(RELEASE_FILES_WORKFLOW_PATH),
    folder: "windows-linux",
    reported: {
      "build-mcp-programs": { "linux-x64": ["release-files-mcp-linux-x64"], "linux-arm64": ["release-files-mcp-linux-arm64"] },
      "build-windows": { sha256sums: ["release-files-windows", "release-files-mcp-windows-x64"] },
      "build-linux": { sha256sums: ["release-files-linux"] },
    },
  },
  macos: {
    path: MACOS_RELEASE_FILES_WORKFLOW_PATH,
    file: path.basename(MACOS_RELEASE_FILES_WORKFLOW_PATH),
    folder: "macos",
    reported: {
      "build-intel-mcp-program": { sha256sums: ["release-files-mcp-macos-x64"] },
      "build-macos": { sha256sums: ["release-files-macos"] },
    },
  },
});

/** Each artifact of one build and the exact files it holds. */
export function filesOfBuild(build, version) {
  const files = expectedReleaseFiles(version);
  const artifacts = Object.values(build.reported).flatMap((outputs) => Object.values(outputs).flat());
  return Object.fromEntries(artifacts.map((artifact) => [artifact, files[artifact]]));
}

export function digestReports(build, version) {
  const files = filesOfBuild(build, version);
  return Object.entries(build.reported).flatMap(([job, outputs]) =>
    Object.entries(outputs).map(([output, artifacts]) => ({ job, output, names: artifacts.flatMap((artifact) => files[artifact]) })));
}

const UNBOUND = "attestation subject not bound to the job that built it";

/**
 * The digest lines to attest, from GitHub's `needs` context: each job may name only its own files, each
 * of them once. The job that signs reads nothing else, so no job speaks for another's file.
 */
export function boundSubjects(build, needs, version) {
  const problems = [];
  const lines = [];
  for (const { job, output, names } of digestReports(build, version)) {
    const seen = new Set();
    for (const line of String(needs?.[job]?.outputs?.[output] ?? "").split("\n").filter((text) => text.trim() !== "")) {
      const [, digest, name] = /^([0-9a-f]{64}) [ *](\S+)$/.exec(line.trimEnd()) ?? [];
      if (!digest) problems.push(`${UNBOUND}: ${job} reported a line that is no digest`);
      else if (!names.includes(name)) problems.push(`${UNBOUND}: ${job} reported ${name}`);
      else if (seen.has(name)) problems.push(`${UNBOUND}: ${job} reported ${name} twice`);
      else lines.push(`${digest}  ${name}`);
      seen.add(name);
    }
    for (const name of names) if (!seen.has(name)) problems.push(`${UNBOUND}: ${job} did not report ${name}`);
  }
  return { problems, lines };
}

/** Why a statement's subjects are not exactly `names`, each once, or nothing. */
function subjectProblems(subjects, names) {
  const found = subjects.map((subject) => String(subject?.name));
  const problems = found.filter((name, at) => found.indexOf(name) !== at).map((name) => `${name} twice`);
  problems.push(...found.filter((name) => !names.includes(name)));
  problems.push(...names.filter((name) => !found.includes(name)).map((name) => `no ${name}`));
  return problems.length === 0 ? [] : [`${UNBOUND}: ${problems.join(", ")}`];
}

/** Why a run of the GitHub API may not supply the files of `build`, or nothing. */
export function runProblems(run, { repo, build }) {
  const problems = [];
  const workflow = String(run?.path ?? "").split("@")[0];
  if (workflow !== build.path) problems.push(`it ran ${workflow || "no workflow"}`);
  if (run?.event !== "workflow_dispatch") problems.push(`it was started by ${run?.event ?? "nothing"}, not by a person's dispatch`);
  if (run?.repository?.full_name !== repo || run?.head_repository?.full_name !== repo) {
    problems.push(`its source is ${run?.head_repository?.full_name ?? "unknown"}, not ${repo}`);
  }
  if (run?.status !== "completed" || run?.conclusion !== "success") {
    problems.push(`it is ${run?.status === "completed" ? run?.conclusion : run?.status ?? "unknown"}, not a success`);
  }
  return problems;
}

/** Files missing from the folder, and files nobody asked for. */
export function folderProblems(dir, expected) {
  const names = (folder) => (existsSync(folder) ? readdirSync(folder).sort() : []);
  const problems = [];
  for (const [artifact, files] of Object.entries(expected)) {
    const found = names(path.join(dir, artifact));
    if (JSON.stringify(found) !== JSON.stringify([...files].sort())) {
      problems.push(`${artifact} holds ${found.join(", ") || "nothing"}, not ${files.join(", ")}`);
    }
  }
  const unknown = names(dir).filter((artifact) => !(artifact in expected));
  if (unknown.length > 0) problems.push(`unknown artifacts: ${unknown.join(", ")}`);
  return problems;
}

/**
 * Why the attestations `gh attestation verify` accepted do not show that this run built this file, or
 * nothing. `gh` has already checked the signature, the signing workflow, both commit digests and the
 * runner; the run, the trigger, the whole list of names and the file's digest are compared here.
 */
export function attestationProblems(verified, { repo, run, name, names, sha256 }) {
  const runUri = `https://github.com/${repo}/actions/runs/${run}/attempts/`;
  const entries = Array.isArray(verified) ? verified : [];
  if (entries.length === 0) return ["no verified attestation"];
  const reasons = [];
  for (const { verificationResult } of entries) {
    const certificate = verificationResult?.signature?.certificate ?? {};
    const subjects = verificationResult?.statement?.subject ?? [];
    const unbound = subjectProblems(subjects, names);
    if (!String(certificate.runInvocationURI ?? "").startsWith(runUri)) reasons.push(`attested by ${certificate.runInvocationURI ?? "no run"}`);
    else if (certificate.buildTrigger !== "workflow_dispatch") reasons.push(`its run was started by ${certificate.buildTrigger ?? "nothing"}`);
    else if (unbound.length > 0) reasons.push(...unbound);
    else if (subjects.find((subject) => subject.name === name).digest?.sha256 !== sha256) reasons.push("attested with another digest");
    else return [];
  }
  return reasons;
}

export function sha256Of(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** The `gh attestation verify` arguments: the workflow of `build`, at this commit, as source and as signer. */
export function attestationArgs({ file, repo, commit, build }) {
  return [
    "attestation", "verify", file, "--repo", repo, "--signer-workflow", `${repo}/${build.path}`,
    "--source-digest", commit, "--signer-digest", commit, "--deny-self-hosted-runners", "--format", "json",
  ];
}

/** What `gh` says when GitHub, or the way to it, did not answer; any other failure is an answer. */
export const UNANSWERED = /HTTP (?:429|5\d\d)|rate limit|timed? ?out|error connecting|connection (?:reset|refused)|no such host|TLS handshake|unexpected EOF/i;
const RETRY_AFTER_MS = [2_000, 8_000];
const sleep = (ms) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Reads JSON from `gh` (or `OATLAS_GH_BIN`), asking again twice when GitHub did not answer. It throws
 * with the command's own message; `unanswered` on the error tells an outage from a refusal.
 */
export function ghJson(args, { wait = sleep } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const result = spawnSync(process.env.OATLAS_GH_BIN || "gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (!result.error && result.status === 0) return JSON.parse(result.stdout);
    const message = (result.error?.message ?? (result.stderr || result.stdout)).trim();
    const unanswered = UNANSWERED.test(message);
    if (!unanswered || attempt === RETRY_AFTER_MS.length) {
      throw Object.assign(new Error(`gh ${args.slice(0, 3).join(" ")} failed: ${message}`), { unanswered });
    }
    wait(RETRY_AFTER_MS[attempt]);
  }
}

export const readRun = (repo, id) => ghJson(["api", `repos/${repo}/actions/runs/${id}`]);

/** Whether `rerun-lost-jobs.yml` is about to start `run` again, so its red is no verdict yet. */
export const isAboutToRerun = (repo, run) =>
  isBetweenAttempts(run, () => ghJson(["api", `repos/${repo}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`]).jobs ?? []);

/**
 * What `laterChangeProblems` says of the commit a run built, asked of GitHub. A beta takes only files of
 * its own tree: the stable promoted from it names that tree as the one inside its programs.
 */
export const readLaterChanges = ({ repo, from, to, channel }) =>
  laterChangeProblems(ghJson(["api", `repos/${repo}/compare/${from}...${to}`]), {
    filesOf: (sha) => ghJson(["api", `repos/${repo}/commits/${sha}`]).files,
    isHarmless: channel === "beta" ? () => false : UNTOUCHED_BY.releaseFiles,
  });

/** `--name=value` arguments, each required unless it has a default and each matching its pattern. */
export function parseOptions(argv, shapes) {
  const options = Object.fromEntries(Object.entries(shapes).map(([name, { fallback }]) => [name, fallback]));
  for (const arg of argv) {
    if (arg === "--") continue;
    const [, name, value] = /^--([a-z-]+)=(.*)$/.exec(arg) ?? [];
    if (!(name in shapes)) throw new Error(`unknown argument: ${arg}`);
    options[name] = value.trim();
  }
  for (const [name, { pattern }] of Object.entries(shapes)) {
    if (!pattern.test(String(options[name] ?? ""))) throw new Error(`--${name} is missing or malformed: ${options[name] ?? "(none)"}`);
  }
  return options;
}

export const REPO = { pattern: /^[\w.-]+\/[\w.-]+$/, fallback: "wlsdks/ontology-atlas" };
export const CHANNEL = { pattern: /^(?:stable|beta)$/, fallback: "stable" };
export const OBJECT_ID = { pattern: /^[0-9a-f]{40}$/ };
