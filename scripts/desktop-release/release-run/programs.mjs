/** How the release commands run gh, git and pnpm; a test replaces each through an environment variable. */
import { spawnSync } from "node:child_process";

export const gitBin = () => process.env.OATLAS_GIT_BIN || "git";
export const pnpmBin = () => process.env.OATLAS_PNPM_BIN || "pnpm";

/**
 * A release command starts a release, commits and pushes. A test hands in a stand-in for each program
 * it runs; one that forgets any is refused here, before the real program is reached.
 */
export function refuseRealProgramsUnderTest(fail) {
  const standIns = ["OATLAS_GH_BIN", "OATLAS_GIT_BIN", "OATLAS_PNPM_BIN"];
  const missing = standIns.filter((name) => !process.env[name]);
  const underTest = process.env.NODE_TEST_CONTEXT !== undefined || missing.length < standIns.length;
  if (underTest && missing.length > 0) {
    fail(`this is a test run, and it would reach the real repository: ${missing.join(" and ")} not set. Hand in a stand-in for each of ${standIns.join(", ")}.`);
  }
}

/**
 * `run(bin, args)`: the output, or the raw spawn result of a failure that `allowFailure` lets pass; any
 * other failure goes to `fail`, which exits or throws. `maxBuffer` is raised because `gh run watch`
 * streams for the whole build and overflows Node's 1 MB default (`spawnSync gh ENOBUFS`).
 */
export function createRun(fail) {
  return (bin, args, { parseJson = false, allowFailure = false, cwd = process.cwd() } = {}) => {
    const result = spawnSync(bin, args, { cwd, encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024 });
    if (result.error) return fail(`failed to run ${bin} ${args.join(" ")}: ${result.error.message}`);
    if (result.status !== 0) {
      if (allowFailure) return result;
      return fail(`${bin} ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim() || `exit ${result.status}`}`);
    }
    if (!parseJson) return result.stdout.trim();
    try {
      return JSON.parse(result.stdout);
    } catch (error) {
      return fail(`${bin} ${args.join(" ")} returned invalid JSON: ${error.message}`);
    }
  };
}

/** `run`, normalised to whether it passed and what it printed. */
export function attempt(run, bin, args, options = {}) {
  const result = run(bin, args, { ...options, allowFailure: true });
  return typeof result === "string"
    ? { ok: true, output: result }
    : { ok: false, output: `${result?.stdout ?? ""}${result?.stderr ?? ""}`.trim() };
}

export function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
