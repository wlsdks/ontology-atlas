import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { heldFolderOf } from "@/entities/vault-session/model/held-folder/held-open";
import { heldVaultThroughRust } from "@/tests/helpers/held-vault-through-rust";
import { verdictsOf } from "@/tests/helpers/made-up-git-history";
import WALK from "../../fixtures/evidence-surfaces-bridge-golden.json";
import { callServerTool } from "../server-session/call-server-tool";

/**
 * One repository, two surfaces: the map (Rust, asked as the map asks it, of the folder held) and
 * `validate_vault` (asked of the running server over stdio) must call the same concepts stale. The
 * fixture holds one of each kind of commit the comparison rule decides. The server reads this
 * repository itself; the map is given the dates and texts recorded from it on 2026-11-28, where
 * every commit has one name, because a hash depends on how the machine stores symlinks.
 */

const repo = { root: "", vault: "", notes: {} as Record<string, string> };

let clock = Date.parse("2026-11-01T00:00:00Z");
function commit(message: string) {
  clock += 60_000;
  const date = new Date(clock).toISOString();
  execFileSync("git", ["-C", repo.root, "add", "-A", "."]);
  execFileSync("git", ["-C", repo.root, "commit", "-qm", message], {
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
}

const FILES: Record<string, [before: string, after: string]> = {
  "src/comment.ts": ["export const a = 1;\n", "// Why a is one.\nexport const a = 1; /* fixed */\n"],
  "src/import.ts": ['import { x } from "./x";\nexport const b = x;\n', 'import {\n  x, // the one\n} from "./lib/x";\nexport const b = x;\n'],
  "src/code.ts": ["export const c = 1;\n", "export const c = 2;\n"],
  "src/alias.ts": ['import { strict as check } from "./rules";\nexport const d = check;\n', 'import { loose as check } from "./rules";\nexport const d = check;\n'],
  "src/space.ts": ["export const e = s.split(' ');\n", "export const e = s.split('');\n"],
  "src/layout.py": ["if x:\n    a()\n    b()\n", "if x:\n    a()\nb()\n"],
  "config/secrets.ts": ["export const key = 1;\n", "// The key.\nexport const key = 1;\n"],
  "src/notes.ts": ["export const n = 1;\n", "LINK"],
  "src/untouched.ts": ["export const u = 1;\n", "export const u = 1;\n"],
};

beforeAll(() => {
  repo.root = realpathSync(mkdtempSync(join(tmpdir(), "ontology-atlas-evidence-surfaces-")));
  repo.vault = join(repo.root, "vault");
  mkdirSync(join(repo.vault, "capabilities"), { recursive: true });
  mkdirSync(join(repo.root, "src"));
  mkdirSync(join(repo.root, "config"));
  execFileSync("git", ["-C", repo.root, "init", "-q", "-b", "main"]);
  execFileSync("git", ["-C", repo.root, "config", "user.name", "Atlas Test"]);
  execFileSync("git", ["-C", repo.root, "config", "user.email", "atlas@example.test"]);
  execFileSync("git", ["-C", repo.root, "config", "commit.gpgsign", "false"]);
  writeFileSync(join(repo.root, ".env.local"), "export const n = 1;\n");
  for (const [path, [before]] of Object.entries(FILES)) writeFileSync(join(repo.root, path), before);
  for (const path of Object.keys(FILES)) {
    const name = path.replace(/^.*\/|\.\w+$/g, "");
    const note = `capabilities/${name}.md`;
    repo.notes[note] = `---\nkind: capability\nslug: capabilities/${name}\ntitle: ${name}\npath: ${path}\n---\n\nCites ${path}.\n`;
    writeFileSync(join(repo.vault, note), repo.notes[note]);
  }
  execFileSync("git", ["-C", repo.root, "add", "-f", ".env.local"]);
  commit("record every concept");
  for (const [path, [, after]] of Object.entries(FILES)) {
    if (after === "LINK") {
      rmSync(join(repo.root, path));
      symlinkSync("../.env.local", join(repo.root, path));
    } else writeFileSync(join(repo.root, path), after);
  }
  commit("change the cited files");
});

afterAll(() => {
  if (repo.root) rmSync(repo.root, { recursive: true, force: true });
});

interface EvidenceDrift {
  checked: boolean;
  counts: { current: number; stale: number; missing: number };
  stale: { slug: string }[];
  missing: { slug: string }[];
}

it("the map and validate_vault call the same concepts current and stale", async () => {
  const answer = await callServerTool(repo.vault, "validate_vault", {}, { repoRoot: repo.root });
  expect(answer.isError, JSON.stringify(answer.value)).toBe(false);
  const drift = (answer.value as { evidenceDrift: EvidenceDrift }).evidenceDrift;
  expect(drift.checked).toBe(true);

  const folder = await heldVaultThroughRust(repo.notes);
  const changes = Object.fromEntries(WALK.changes.map((change) => [change.path, change]));
  const texts = WALK.readings.map((reading) => ({ ...reading, commit: WALK.changes[0]!.lastCommit }));
  const verdicts = await verdictsOf(folder, heldFolderOf(folder.vault().manifest)!, { documents: changes, cited: changes, texts });
  const named = (wanted: (verdict: string) => boolean) =>
    [...verdicts].flatMap(([id, verdict]) => (wanted(verdict) ? [id.replace("capability:", "capabilities/")] : [])).sort();
  const mapStale = named((verdict) => verdict !== "current");
  const serverStale = [...drift.stale, ...drift.missing].map((row) => row.slug).sort();

  expect(mapStale).toEqual(serverStale);
  expect(serverStale).toEqual([
    "capabilities/alias",
    "capabilities/code",
    "capabilities/layout",
    "capabilities/notes",
    "capabilities/secrets",
    "capabilities/space",
  ]);
  expect(named((verdict) => verdict === "current")).toHaveLength(drift.counts.current);
  expect(drift.counts.stale + drift.counts.missing).toBe(mapStale.length);
});
