/**
 * A checkout of one commit for one step of a release, removed afterwards. The checkout a person works in
 * keeps its branch and its files, and a landing may clear the worktree the command was started from.
 */
import { mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { processIsAlive } from "../../landing/bundle-branches.mjs";
import { attempt, gitBin } from "./programs.mjs";

const FOLDER = "atlas-release-";

/** Folders of commands that were stopped before they could clear them: the name says whose each is. */
function clearAbandoned() {
  for (const name of readdirSync(tmpdir())) {
    const pid = Number(new RegExp(`^${FOLDER}(\\d+)-`).exec(name)?.[1]);
    if (!pid || processIsAlive(pid)) continue;
    try {
      rmSync(join(tmpdir(), name), { recursive: true, force: true });
    } catch {
      // Another user's folder is theirs to clear.
    }
  }
}

/** `callback(folder)` in a detached worktree of `commit`, beside the repository `home` belongs to. */
export function withOwnCheckout({ run, home, commit }, callback) {
  clearAbandoned();
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), `${FOLDER}${process.pid}-`)));
  const folder = join(scratch, "tree");
  try {
    // The checkout hook can start a program build; a step that needs installed packages asks for them.
    run(gitBin(), ["-c", "core.hooksPath=/dev/null", "worktree", "add", "--detach", "--quiet", folder, commit], { cwd: home });
    return callback(folder);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    attempt(run, gitBin(), ["worktree", "prune"], { cwd: home });
  }
}
