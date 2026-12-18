import { beforeAll, describe, expect, it } from "vitest";

import { heldFolderOf } from "@/entities/vault-session/model/held-folder/held-open";
import { heldVaultThroughRust } from "@/tests/helpers/held-vault-through-rust";
import { verdictsOf, type MadeUpHistory } from "@/tests/helpers/made-up-git-history";
import { COMPARABLE_CODE_CASES } from "../../fixtures/comparable-code-cases.mjs";
import DOCUMENT_DATING from "../../fixtures/document-dating-cases.json";
import DATING_WALKS from "../../fixtures/document-dating-walks-golden.json";

/**
 * What the map says of a concept and the code it cites, held to tables whose verdicts were written
 * down apart from the code that gives them. The map and `validate_vault` run one rule
 * (`src-tauri/crates/vault-validation/src/evidence_verdict.rs`), asked here as the map asks it, of a
 * folder Rust holds and a made-up history.
 */

const DOC = "2026-09-10T00:00:00Z";
const MOVED = "2026-09-12T00:00:00Z";
const STILL = "2026-09-01T00:00:00Z";
const COMMIT = "a".repeat(40);

const note = (title: string, cited: readonly string[]) => {
  const [own, ...elements] = cited;
  return `---\nkind: capability\ntitle: ${title}\n${own ? `path: ${JSON.stringify(own)}\n` : ""}elements: ${JSON.stringify(elements)}\n---\n`;
};

/** The verdict of each note of `notes`, by its name; `unknown` when the map draws none. */
async function verdictsByName(notes: ReadonlyMap<string, string>, history: MadeUpHistory): Promise<(name: string) => string> {
  const folder = await heldVaultThroughRust(Object.fromEntries([...notes].map(([name, text]) => [`capabilities/${name}.md`, text])));
  const verdicts = await verdictsOf(folder, heldFolderOf(folder.vault().manifest)!, history);
  return (name) => verdicts.get(`capability:${name}`) ?? "unknown";
}

describe("a concept against the code it cites", () => {
  const CASES = [
    { name: "every cited file unchanged", cites: ["src/still.ts"], expected: "current" },
    { name: "a cited file moved after the document", cites: ["src/still.ts", "src/moved.ts"], expected: "stale" },
    { name: "a cited path is gone", cites: ["src/gone.ts"], expected: "gone" },
    { name: "gone and undated together", cites: ["src/undated.ts", "src/gone.ts"], expected: "gone" },
    { name: "moved and undated together", cites: ["src/undated.ts", "src/moved.ts"], expected: "stale" },
    { name: "only a folder moved", cites: ["src/folder"], expected: "unknown" },
    { name: "a folder moved and a file moved", cites: ["src/folder", "src/moved.ts"], expected: "stale" },
    { name: "the document has no date", cites: ["src/moved.ts"], undated: true, expected: "unknown" },
    { name: "the cited path has no date", cites: ["src/undated.ts"], expected: "unknown" },
    { name: "nothing cited", cites: [], expected: "unknown" },
  ];
  let verdictOf: (name: string) => string;
  beforeAll(async () => {
    const notes = new Map(CASES.map(({ name, cites }, at) => [`case-${at}`, note(name, cites)]));
    const undated = CASES.flatMap(({ undated }, at) => (undated ? [[`capabilities/case-${at}.md`, { exists: true }] as const] : []));
    verdictOf = await verdictsByName(notes, {
      documents: Object.fromEntries(undated),
      cited: {
        "src/moved.ts": { exists: true, lastChangedAt: MOVED },
        "src/still.ts": { exists: true, lastChangedAt: STILL },
        "src/gone.ts": { exists: false, lastChangedAt: STILL },
        "src/folder": { exists: true, isDir: true, lastChangedAt: MOVED },
        "src/undated.ts": { exists: true },
      },
      others: { exists: true, lastChangedAt: DOC, lastCommit: COMMIT },
    });
  });

  it.each(CASES.map((testCase, at) => ({ ...testCase, at })))("$name → $expected", ({ at, expected }) => {
    expect(verdictOf(`case-${at}`)).toBe(expected);
  });
});

describe("comment-only changes", () => {
  let verdictOf: (name: string) => string;
  beforeAll(async () => {
    // Each case under a folder of its own: two cases may name one file.
    const pathOf = (at: number) => `case-${at}/${COMPARABLE_CODE_CASES[at]!.path}`;
    const all = COMPARABLE_CODE_CASES.map((_, at) => at);
    verdictOf = await verdictsByName(new Map(all.map((at) => [`case-${at}`, note(`Case ${at}`, [pathOf(at)])])), {
      cited: Object.fromEntries(all.map((at) => [pathOf(at), { exists: true, lastChangedAt: MOVED }])),
      others: { exists: true, lastChangedAt: DOC, lastCommit: COMMIT },
      texts: all.map((at) => ({ path: pathOf(at), commit: COMMIT, before: COMPARABLE_CODE_CASES[at]!.before, after: COMPARABLE_CODE_CASES[at]!.after })),
    });
  });

  it.each(COMPARABLE_CODE_CASES.map((testCase, at) => ({ ...testCase, at })))("$name → same: $same", ({ at, same }) => {
    expect(verdictOf(`case-${at}`)).toBe(same ? "current" : "stale");
  });

  it("reads a file that could not be read at the note's commit as changed", async () => {
    const texts = [{ path: "src/moved.ts", commit: COMMIT, before: null, after: "const a = 1;\n" }];
    const cited = { "src/moved.ts": { exists: true, lastChangedAt: MOVED } };
    const verdict = await verdictsByName(new Map([["pay", note("Pay", ["src/moved.ts"])]]), {
      cited, texts, others: { exists: true, lastChangedAt: DOC, lastCommit: COMMIT },
    });
    expect(verdict("pay")).toBe("stale");
  });
});

describe("a document is dated by its bytes", () => {
  const vaultFolder = DOCUMENT_DATING.document.split("/")[0]!;
  const documentKey = DOCUMENT_DATING.document.slice(vaultFolder.length + 1);
  const walks = DATING_WALKS.walks as Record<string, { document: { exists: boolean; lastChangedAt: string | null }; code: { exists: boolean; lastChangedAt: string | null } }>;

  it("records a walk for every case of the shared table", () => {
    expect(Object.keys(walks).sort()).toEqual(DOCUMENT_DATING.cases.map((testCase) => testCase.name).sort());
  });

  it.each(DOCUMENT_DATING.cases)("$name → $verdict", async (testCase) => {
    const walk = walks[testCase.name]!;
    const folder = await heldVaultThroughRust({ [documentKey]: note("Subject", [DOCUMENT_DATING.code]) });
    const history = { documents: { [documentKey]: walk.document }, cited: { [DOCUMENT_DATING.code]: walk.code } };
    const verdicts = await verdictsOf(folder, heldFolderOf(folder.vault().manifest)!, history);
    expect([...verdicts.values()]).toEqual([testCase.verdict]);
  });
});
