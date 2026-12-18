import { describe, expect, it } from "vitest";
import { heldJudgement } from "@/tests/helpers/held-judgement";
import golden from "../../fixtures/meaning-findings-golden.json";

/**
 * **The body half of the validator contract.**
 *
 * `src-tauri/crates/vault-document/src/body_findings.rs` decides what a concept's body leaves
 * unsaid, for the app, the MCP server and the scripts alike. Each row states a note and the codes it
 * must get; the headings, starters and sentences in `tests/fixtures/meaning-findings-golden.json`
 * are the script server's, recorded 2026-11-28.
 *
 * Only `folder-only-evidence` is absent: it asks the filesystem whether a cited path is a
 * directory, which an open folder of notes deliberately does not do.
 *
 * Every row exists because it once decided something:
 *  - the `## Definition`-first shape, which the qualification lane writes and an
 *    earlier version of the rule accused 15 of 16 nodes over;
 *  - the title-restatement shape, the review falsifier for the length-only rule;
 *  - the three evidence-limit phrasings a real builder produced;
 *  - a placeholder-only `## Uncertainty`, because a slot is not an answer;
 *  - a fenced `##` comment, which must not invent a section that is not there.
 */

interface BodyCase {
  name: string;
  kind: string;
  title: string;
  slug: string;
  body: string;
  /** The codes the note must get, sorted. */
  expected: string[];
}

/** A capability body with every meaning question answered — the negative baseline. */
const FULL_CAPABILITY_BODY =
  "# Vault Compiler\n\n" +
  "Turns a reviewed folder of Markdown into a graph a reader can walk without opening code.\n\n" +
  "## Includes\n\n" +
  "- Reading frontmatter relations from every document in the folder\n\n" +
  "## Excludes\n\n" +
  "- Drawing the result on screen, which the map surface owns\n\n" +
  "## Uncertainty\n\n" +
  "- Whether a folder with symlinked subtrees behaves the same was never measured\n";

const CASES: BodyCase[] = [
  {
    name: "a capability that answers every question is clean",
    kind: "capability",
    title: "Vault Compiler",
    slug: "capabilities/vault-compiler",
    body: FULL_CAPABILITY_BODY,
    expected: [],
  },
  {
    name: "the shape the qualification lane writes: nothing above the first `##`, definition under a heading",
    kind: "capability",
    title: "Vault Compiler",
    slug: "capabilities/vault-compiler",
    body:
      "# Vault Compiler\n\n" +
      "## Definition\n\n" +
      "Turns a reviewed folder of Markdown into a graph a reader can walk without opening code.\n\n" +
      "## Includes\n\n- Reading frontmatter relations from every document\n\n" +
      "## Excludes\n\n- Drawing the result on screen, which the map owns\n\n" +
      "## Uncertainty\n\n- The symlinked-subtree case was never measured\n",
    expected: [],
  },
  {
    name: "a body that opens straight into headings has no definition",
    kind: "element",
    title: "Token Rotator",
    slug: "elements/token-rotator",
    body: "# Token Rotator\n\n## Uncertainty\n\n- The refresh path was never opened\n",
    expected: ["definition-missing"],
  },
  {
    name: "a definition that only restates the title is still missing (the review falsifier)",
    kind: "element",
    title: "Bottom Tab Bar",
    slug: "elements/bottom-tab-bar",
    body:
      "# Bottom Tab Bar\n\n" +
      "Mobile and web bottom tab navigation bar for the app.\n\n" +
      "## Uncertainty\n\n- The tablet layout was not measured\n",
    expected: ["definition-missing"],
  },
  {
    name: "the untouched starter scaffold fails every body check at once",
    kind: "capability",
    title: "Vault Compiler",
    slug: "capabilities/vault-compiler",
    body: golden.starterBodyForCapability,
    expected: ["boundary-missing", "boundary-missing", "definition-missing", "uncertainty-missing"],
  },
  {
    name: "a capability with no `## Excludes` misses one boundary side",
    kind: "capability",
    title: "Vault Compiler",
    slug: "capabilities/vault-compiler",
    body:
      "# Vault Compiler\n\n" +
      "Turns a reviewed folder of Markdown into a graph a reader can walk without opening code.\n\n" +
      "## Includes\n\n- Reading frontmatter relations from every document\n\n" +
      "## Uncertainty\n\n- The symlinked-subtree case was never measured\n",
    expected: ["boundary-missing"],
  },
  {
    name: "`## Out of scope` is read as the excludes side, not as a scope heading",
    kind: "domain",
    title: "Agent Integration",
    slug: "domains/agent-integration",
    body:
      "# Agent Integration\n\n" +
      "Owns how an outside coding agent reaches this vault and what it is allowed to change.\n\n" +
      "## In scope\n\n- The stdio MCP child this product starts itself\n\n" +
      "## Out of scope\n\n- The coding agent's own provider traffic, which Atlas never sees\n\n" +
      "## Uncertainty\n\n- The Windows launcher path was not exercised\n",
    expected: [],
  },
  {
    name: "an exclusion naming a survey that did not inspect is an evidence limit",
    kind: "capability",
    title: "Vault Compiler",
    slug: "capabilities/vault-compiler",
    body: FULL_CAPABILITY_BODY.replace(
      "- Drawing the result on screen, which the map surface owns",
      "- The retry queue, which this survey did not inspect",
    ),
    expected: ["epistemic-exclusion"],
  },
  {
    name: "an exclusion naming a file that was not read is an evidence limit",
    kind: "capability",
    title: "Vault Compiler",
    slug: "capabilities/vault-compiler",
    body: FULL_CAPABILITY_BODY.replace(
      "- Drawing the result on screen, which the map surface owns",
      "- `typings/index.d.ts`, the TypeScript surface, which was not read",
    ),
    expected: ["epistemic-exclusion"],
  },
  {
    name: "an exclusion naming something not carried as a node is an evidence limit",
    kind: "capability",
    title: "Vault Compiler",
    slug: "capabilities/vault-compiler",
    body: FULL_CAPABILITY_BODY.replace(
      "- Drawing the result on screen, which the map surface owns",
      "- `index.js`, the package front door, which is not carried as a node in this first pass",
    ),
    expected: ["epistemic-exclusion"],
  },
  {
    name: "an ordinary product boundary is not accused of being an evidence limit",
    kind: "capability",
    title: "Vault Compiler",
    slug: "capabilities/vault-compiler",
    body: FULL_CAPABILITY_BODY.replace(
      "- Drawing the result on screen, which the map surface owns",
      "- Flags, which are options rather than positional arguments",
    ),
    expected: [],
  },
  {
    name: "an `## Uncertainty` holding only the template placeholder is empty",
    kind: "element",
    title: "Token Rotator",
    slug: "elements/token-rotator",
    body:
      "# Token Rotator\n\n" +
      "Holds the one address every agent-facing link resolves to, so a moved surface renames once.\n\n" +
      "## Uncertainty\n\n- <what you did not read or could not check>\n",
    expected: ["uncertainty-missing"],
  },
  {
    name: "`## Open questions` counts as the same section",
    kind: "element",
    title: "Token Rotator",
    slug: "elements/token-rotator",
    body:
      "# Token Rotator\n\n" +
      "Holds the one address every agent-facing link resolves to, so a moved surface renames once.\n\n" +
      "## Open questions\n\n- Whether the refresh window survives a clock change\n",
    expected: [],
  },
  {
    name: "a fenced `##` comment does not invent a section",
    kind: "element",
    title: "Token Rotator",
    slug: "elements/token-rotator",
    body:
      "# Token Rotator\n\n" +
      "Holds the one address every agent-facing link resolves to, so a moved surface renames once.\n\n" +
      "```sh\n## Uncertainty\necho not a heading\n```\n",
    expected: ["uncertainty-missing"],
  },
  {
    name: "a project carries no definition, boundary, or uncertainty duty",
    kind: "project",
    title: "Ontology Atlas",
    slug: "ontology-atlas",
    body: "# Ontology Atlas\n\nA local-first codebase ontology.\n",
    expected: [],
  },
  {
    name: "a flat slug groups with nothing",
    kind: "element",
    title: "Token Rotator",
    slug: "token-rotator",
    body:
      "# Token Rotator\n\n" +
      "Holds the one address every agent-facing link resolves to, so a moved surface renames once.\n\n" +
      "## Uncertainty\n\n- The older app build's deep-link fallback was not read\n",
    expected: ["slug-outside-kind-folder"],
  },
];

/** The codes the open folder holds of one note. */
async function codesOf({ kind, title, slug, body }: Pick<BodyCase, "kind" | "title" | "slug" | "body">) {
  const folder = await heldJudgement({ [slug]: `---\nkind: ${kind}\ntitle: ${title}\n---\n${body}` });
  return [...(folder.row(slug).meaningFindings ?? [])].sort();
}

describe("meaning findings: a note gets the codes its row names", () => {
  it.each(CASES.map((bodyCase) => [bodyCase.name, bodyCase] as const))("%s", async (_name, bodyCase) => {
    expect(await codesOf(bodyCase)).toEqual([...bodyCase.expected].sort());
  });
});

describe("meaning findings against the recorded headings, starters and sentences", () => {
  const element = { kind: "element", title: "Token Rotator", slug: "elements/token-rotator" };
  const capability = { kind: "capability", title: "Vault Compiler", slug: "capabilities/vault-compiler" };
  const DEFINITION = "Holds the one address every agent-facing link resolves to, so a moved surface renames once.";

  it("an untouched starter of a kind that must say what it means is not an answer", async () => {
    for (const kind of ["domain", "capability", "element"] as const) {
      const codes = await codesOf({ kind, title: "Sample Title", slug: `${golden.folders[kind]}sample`, body: golden.starterBodies[kind] });
      expect(codes, kind).toEqual(expect.arrayContaining(["definition-missing", "uncertainty-missing"]));
    }
  });

  it.each(golden.headings.definition)("reads a definition under `## %s`", async (heading) => {
    const body = `## ${heading}\n\n${DEFINITION}\n\n## Uncertainty\n\n- The tablet layout was not measured\n`;
    expect(await codesOf({ ...element, body })).toEqual([]);
  });

  it.each(golden.headings.uncertainty)("reads what is not known under `## %s`", async (heading) => {
    expect(await codesOf({ ...element, body: `${DEFINITION}\n\n## ${heading}\n\n- The tablet layout was not measured\n` })).toEqual([]);
  });

  it.each([
    ...golden.headings.includes.map((heading) => ["Includes", heading]),
    ...golden.headings.excludes.map((heading) => ["Excludes", heading]),
  ])("reads the %s side under `## %s`", async (side, heading) => {
    expect(await codesOf({ ...capability, body: FULL_CAPABILITY_BODY.replace(`## ${side}`, `## ${heading}`) })).toEqual([]);
  });

  it("an exclusion is an evidence limit exactly where the recording says so", async () => {
    const recorded = Object.entries(golden.epistemic);
    expect(recorded.some(([, verdict]) => verdict)).toBe(true);
    expect(recorded.some(([, verdict]) => !verdict)).toBe(true);
    for (const [sentence, verdict] of recorded) {
      const body = FULL_CAPABILITY_BODY.replace("- Drawing the result on screen, which the map surface owns", `- ${sentence}`);
      expect(await codesOf({ ...capability, body }), sentence).toEqual(verdict ? ["epistemic-exclusion"] : []);
    }
  });
});
