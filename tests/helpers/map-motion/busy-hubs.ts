import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";

/**
 * A vault of domains whose busy hubs have neighbours with long names, short enough that a domain fits
 * 1512 wide at the zoom that reads it clear, and a dependency across each domain pair. One
 * description, as Markdown for a page to open and as the graph the app reads from it.
 */

const DOMAINS = ["orders", "catalog", "payments", "shipping", "returns", "inventory"];
const CAPABILITIES_PER_DOMAIN = 6;
const ELEMENTS_PER_CAPABILITY = 3;
/** Each domain's hub needs three of its siblings and is needed by two, so it lights five in its own domain. */
const HUB_NEEDS = [1, 2, 3];
const HUB_NEEDED_BY = [4, 5];
/** Elements of the hub's first two needs that the hub also needs, so its lit picture names elements. */
const HUB_ELEMENT_NEEDS = [1, 2];

/** The concepts a selected hub shows in its own domain: itself, the domain and its neighbours there. */
export const HUB_PICTURE = 2 + HUB_NEEDS.length + HUB_NEEDED_BY.length;
/** Domains and capabilities, each a disc of the Flat map. */
export const HUB_DISCS = DOMAINS.length * (1 + CAPABILITIES_PER_DOMAIN);

interface Concept {
  kind: "project" | "domain" | "capability" | "element";
  slug: string;
  title: string;
  contains: string[];
  needs: string[];
}

/** With `elementNeeds` each hub also needs its siblings' elements, whose names then compete with the hub's. */
function concepts(elementNeeds: boolean): Concept[] {
  const name = (d: number) => DOMAINS[d % DOMAINS.length]!;
  const capability = (d: number, c: number) => `capabilities/${name(d)}-${c}`;
  const elementsOf = (d: number, c: number) => Array.from({ length: ELEMENTS_PER_CAPABILITY }, (_, e) => `elements/${name(d)}-${c}-${e}`);
  const members = Array.from({ length: CAPABILITIES_PER_DOMAIN }, (_, c) => c);
  return [
    { kind: "project", slug: "atlas", title: "Atlas", contains: DOMAINS.map((d) => `domains/${d}`), needs: [] },
    ...DOMAINS.flatMap((domain, d): Concept[] => [
      { kind: "domain", slug: `domains/${domain}`, title: domain, contains: members.map((c) => capability(d, c)), needs: [] },
      ...members.flatMap((c): Concept[] => [
        {
          kind: "capability",
          slug: capability(d, c),
          title: c === 0 ? `${domain} hub` : `${domain} step ${c} named at length`,
          contains: elementsOf(d, c),
          needs: c === 0
            ? [...HUB_NEEDS.map((n) => capability(d, n)), capability(d + 1, 1), ...(elementNeeds ? HUB_ELEMENT_NEEDS.flatMap((n) => elementsOf(d, n)) : [])]
            : HUB_NEEDED_BY.includes(c) ? [capability(d, 0)] : [],
        },
        ...elementsOf(d, c).map((slug): Concept => ({ kind: "element", slug, title: slug.slice("elements/".length), contains: [], needs: [] })),
      ]),
    ]),
  ];
}

const HOLDS = { project: "domains", domain: "capabilities", capability: "elements", element: "elements" } as const;

export function busyHubFiles(elementNeeds = false): Record<string, string> {
  return Object.fromEntries(concepts(elementNeeds).map(({ kind, slug, title, contains, needs }) => [
    `${slug}.md`,
    ["---", `kind: ${kind}`, `title: ${title}`, `slug: ${slug}`, ...(contains.length ? [`${HOLDS[kind]}: [${contains.join(", ")}]`] : []), ...(needs.length ? [`depends_on: [${needs.join(", ")}]`] : []), "---", "", `# ${title}`, "", `${title} keeps one boundary of the product honest.`, ""].join("\n"),
  ]));
}

type Graph = { nodes: KnowledgeGraphNode[]; edges: KnowledgeGraphEdge[] };

/** Three domains of six, a cloud so small on Neural that the corner of its box can stand on the canvas with no concept in it. */
export function smallCloudGraph(): Graph {
  const capability = (d: number, c: number) => `capabilities/d${d}c${c}`;
  return graphOf([
    { kind: "project", slug: "shop", title: "Shop", contains: [0, 1, 2].map((d) => `domains/d${d}`), needs: [] },
    ...[0, 1, 2].flatMap((d): Concept[] => [
      { kind: "domain", slug: `domains/d${d}`, title: `Area ${d}`, contains: [0, 1, 2, 3, 4, 5].map((c) => capability(d, c)), needs: [] },
      ...[0, 1, 2, 3, 4, 5].map((c): Concept => ({ kind: "capability", slug: capability(d, c), title: `Area ${d} step ${c}`, contains: [], needs: c > 0 ? [capability(d, Math.floor(c / 2))] : d > 0 ? [capability(d - 1, 0)] : [] })),
    ]),
  ]);
}

export const busyHubGraph = (elementNeeds = false): Graph => graphOf(concepts(elementNeeds));

function graphOf(all: readonly Concept[]): Graph {
  const idOf = new Map(all.map(({ kind, slug }) => [slug, `${kind}:${slug.slice(slug.indexOf("/") + 1)}`]));
  const edge = (from: string, to: string, type: string) => ({ id: `${from}--${type}-->${to}`, from, to, type, evidenceIds: [], lastApprovedBy: "" });
  return {
    nodes: all.map(({ kind, slug, title }) => ({ id: idOf.get(slug)!, title, display: title, kind, sourceSlug: slug, hasOwnDocument: true })) as unknown as KnowledgeGraphNode[],
    edges: all.flatMap(({ slug, contains, needs }) => [
      ...contains.map((to) => edge(idOf.get(slug)!, idOf.get(to)!, "contains")),
      ...needs.map((to) => edge(idOf.get(slug)!, idOf.get(to)!, "depends_on")),
    ]) as unknown as KnowledgeGraphEdge[],
  };
}
