import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { derivationToInsight } from "@/features/vault-ontology/model/use-ontology-insight";
import { impactOfDependents } from "@/widgets/ontology-map";
import { buildMarkdown } from "@/shared/lib/vault-document/frontmatter-codec.mjs";
import { NEURAL_IMPACT_CASES } from "../../fixtures/neural-impact-cases.mjs";
import { reachThroughRust } from "../../helpers/graph-answers-through-rust";
import { heldFolderThroughRust } from "../../helpers/held-folder-through-rust";
import { callServerTools } from "../server-session/call-server-tool";

/**
 * A person selecting a concept in Neural and an agent asking the server's `impact` must be told the
 * same concepts at the same distances: one table runs through both, each from the same frontmatter,
 * and the server is asked over stdio.
 */

/**
 * The comparison holds at a covering depth and limit: the server's default call stops at depth 2 and
 * 100 results, while Neural lights the whole reach. 10 and 500 cover every case and the dogfood vault.
 */
const SERVER_DEPTH = 10;

type CaseDocs = readonly { slug: string; frontmatter: Record<string, unknown> }[];
type Impact = Record<string, number>;

const filesOf = (docs: CaseDocs) => Object.fromEntries(docs.map(({ slug, frontmatter }) => [`${slug}.md`, buildMarkdown({ frontmatter, body: `${slug}.` })]));

/** What the map lights for each center, as the app's Rust code answers the page. */
async function mapImpactsOf(files: Readonly<Record<string, string>>, centers: readonly string[]): Promise<Map<string, Impact>> {
  const held = await heldFolderThroughRust(files);
  const { nodes } = derivationToInsight(held.mirror.ontology, "en");
  const slugOf = new Map(nodes.map((node) => [node.id, node.agentSlug] as const));
  const impacts = new Map<string, Impact>();
  for (const center of centers) {
    const centerId = nodes.find((node) => node.agentSlug === center)?.id;
    expect(centerId, `${center} is not on the map`).toBeDefined();
    const { dependents } = await reachThroughRust(held.identity, { ask: "around", concept: centerId! });
    const { distance } = impactOfDependents(centerId!, dependents!);
    impacts.set(center, Object.fromEntries([...distance].map(([id, hops]) => [slugOf.get(id) ?? `unnamed:${id}`, hops])));
  }
  return impacts;
}

/** The incoming impact of each center, asked of a vault folder in one server session. */
async function serverImpactsOf(vault: string, centers: readonly string[]): Promise<Map<string, Impact>> {
  const answers = await callServerTools(
    vault,
    centers.map((center) => ({
      name: "query_ontology",
      arguments: { operation: "impact", slug: center, direction: "incoming", depth: SERVER_DEPTH, limit: 500 },
    })),
  );
  return new Map(
    centers.map((center, index) => {
      const answer = answers[index];
      expect(answer.isError, `${center}: ${String(answer.value)}`).toBe(false);
      const result = answer.value as { limited: boolean; nodes: { slug: string; distance: number }[] };
      expect(result.limited).toBe(false);
      return [center, Object.fromEntries(result.nodes.map((row) => [row.slug, row.distance]))] as const;
    }),
  );
}

function writeVault(vault: string, docs: CaseDocs) {
  for (const [path, text] of Object.entries(filesOf(docs))) {
    const file = join(vault, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

describe("impact case table (Neural vs the server's impact)", () => {
  for (const testCase of NEURAL_IMPACT_CASES) {
    describe(testCase.name, () => {
      it("Neural's impact distances equal the expected ones", async () => {
        const impacts = await mapImpactsOf(filesOf(testCase.docs), [testCase.center]);
        expect(impacts.get(testCase.center)).toEqual(testCase.expected);
      });

      it("the server's impact, incoming, equals the expected ones", async () => {
        const vault = mkdtempSync(join(tmpdir(), "atlas-neural-impact-"));
        try {
          writeVault(vault, testCase.docs);
          const impacts = await serverImpactsOf(vault, [testCase.center]);
          expect(impacts.get(testCase.center)).toEqual(testCase.expected);
        } finally {
          rmSync(vault, { recursive: true, force: true });
        }
      }, 30_000);
    });
  }
});

describe("dogfood vault: every concept's impact agrees", () => {
  const vault = join(process.cwd(), "docs/ontology");
  const files = Object.fromEntries(
    readdirSync(vault, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".md")).map((path) => [path, readFileSync(join(vault, path), "utf8")]),
  );
  const centers = Object.keys(files).filter((path) => /^(capabilities|elements)\//.test(path)).map((path) => path.replace(/\.md$/, ""));
  let viaServer = new Map<string, Impact>();
  let onMap = new Map<string, Impact>();

  beforeAll(async () => {
    viaServer = await serverImpactsOf(vault, centers);
    onMap = await mapImpactsOf(files, centers);
  }, 120_000);

  it("reads a vault where some impact reaches three distances", () => {
    expect(centers.some((slug) => Object.values(viaServer.get(slug) ?? {}).some((distance) => distance >= 3))).toBe(true);
  });

  it("gives every capability and element the same impact on the map as over the server", () => {
    const inOrder = (impact: Impact | undefined) => JSON.stringify(Object.entries(impact ?? {}).sort());
    expect(centers.length).toBeGreaterThan(50);
    expect(centers.filter((slug) => inOrder(onMap.get(slug)) !== inOrder(viaServer.get(slug)))).toEqual([]);
  });
});
