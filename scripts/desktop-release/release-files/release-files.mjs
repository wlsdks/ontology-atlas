/**
 * What makes a file built before the tag the same file this release would build. `find-release-files.mjs`
 * asks it of a run, `take-release-files.mjs` asks it again of the run and of every file.
 *
 * The argument: `build-release-files.yml` takes no input, so its commit alone decides its files. A
 * Git tree id names every file of a commit, this workflow, the toolchain pin and the lock files
 * included, so a run on a commit with this release's tree had this release's inputs. GitHub signs, in
 * each file's attestation, the workflow, commit, trigger, runner and run that built it; no step of
 * that run can change those fields, so a file from any other run, branch or workflow is refused.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { LINUX_UPDATER_PACKAGES } from "../build-updater-manifest.mjs";
import { windowsInstallerName } from "../../download/stage-windows-release-assets.mjs";

export const FILES_WORKFLOW = "build-release-files.yml";
export const FILES_WORKFLOW_PATH = `.github/workflows/${FILES_WORKFLOW}`;
const RELEASE_WORKFLOW_PATH = ".github/workflows/release-macos.yml";

/** Each artifact of one build and the exact files it holds for `version`. */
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

/** Why a run of the GitHub API may not supply this release, or nothing. `thisRun` built them itself. */
export function runProblems(run, { repo, tree, thisRun = "" }) {
  const problems = [];
  const own = thisRun !== "" && String(run?.id) === String(thisRun);
  const workflow = String(run?.path ?? "").split("@")[0];
  if (workflow !== (own ? RELEASE_WORKFLOW_PATH : FILES_WORKFLOW_PATH)) problems.push(`it ran ${workflow || "no workflow"}`);
  if (run?.event !== "workflow_dispatch") problems.push(`it was started by ${run?.event ?? "nothing"}, not by a person's dispatch`);
  if (run?.repository?.full_name !== repo || run?.head_repository?.full_name !== repo) {
    problems.push(`its source is ${run?.head_repository?.full_name ?? "unknown"}, not ${repo}`);
  }
  if (run?.head_commit?.tree_id !== tree) problems.push(`it built tree ${run?.head_commit?.tree_id ?? "unknown"}, not ${tree}`);
  if (!own && (run?.status !== "completed" || run?.conclusion !== "success")) {
    problems.push(`it is ${run?.status === "completed" ? run?.conclusion : run?.status ?? "unknown"}, not a success`);
  }
  return problems;
}

/**
 * Why the built commit's history may not stand for the release's, or nothing. The app's documents show
 * the dates Git history gives them, so the built commit must be in the release's history with only merge
 * commits after it. `compare` is GitHub's comparison from the built commit to the release.
 */
export function historyProblems(compare) {
  if (compare?.status === "identical") return [];
  const commits = compare?.commits ?? [];
  if (compare?.status !== "ahead") return [`the release does not contain the built commit (${compare?.status ?? "unknown"})`];
  if (commits.length === 0 || commits.length !== compare.total_commits) return ["the commits after the built one could not all be read"];
  const changes = commits.filter((commit) => (commit?.parents ?? []).length < 2).map((commit) => String(commit?.sha).slice(0, 12));
  return changes.length === 0 ? [] : [`commits that are no merge came after the built one: ${changes.join(", ")}`];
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
 * runner; the run, the trigger and the file's name are compared here.
 */
export function attestationProblems(verified, { repo, run, name, sha256 }) {
  const runUri = `https://github.com/${repo}/actions/runs/${run}/attempts/`;
  const entries = Array.isArray(verified) ? verified : [];
  if (entries.length === 0) return ["no verified attestation"];
  const reasons = [];
  for (const { verificationResult } of entries) {
    const certificate = verificationResult?.signature?.certificate ?? {};
    const subjects = verificationResult?.statement?.subject ?? [];
    if (!String(certificate.runInvocationURI ?? "").startsWith(runUri)) reasons.push(`attested by ${certificate.runInvocationURI ?? "no run"}`);
    else if (certificate.buildTrigger !== "workflow_dispatch") reasons.push(`its run was started by ${certificate.buildTrigger ?? "nothing"}`);
    else if (!subjects.some((subject) => subject?.name === name && subject?.digest?.sha256 === sha256)) reasons.push("attested under another name");
    else return [];
  }
  return reasons;
}

export function sha256Of(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** The `gh attestation verify` arguments: this workflow, at this commit, as source and as signer. */
export function attestationArgs({ file, repo, commit }) {
  return [
    "attestation", "verify", file, "--repo", repo, "--signer-workflow", `${repo}/${FILES_WORKFLOW_PATH}`,
    "--source-digest", commit, "--signer-digest", commit, "--deny-self-hosted-runners", "--format", "json",
  ];
}

/** Runs `gh` (or `OATLAS_GH_BIN`) and gives its JSON; throws with the command's own message. */
export function ghJson(args) {
  const result = spawnSync(process.env.OATLAS_GH_BIN || "gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    throw new Error(`gh ${args.slice(0, 3).join(" ")} failed: ${(result.error?.message ?? (result.stderr || result.stdout)).trim()}`);
  }
  return JSON.parse(result.stdout);
}

export const readRun = (repo, id) => ghJson(["api", `repos/${repo}/actions/runs/${id}`]);
export const readComparison = (repo, from, to) => ghJson(["api", `repos/${repo}/compare/${from}...${to}`]);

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
export const OBJECT_ID = { pattern: /^[0-9a-f]{40}$/ };
