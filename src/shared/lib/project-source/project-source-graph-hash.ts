/**
 * UTF-16 code-unit order, the order the server's `answer_format::utf16::compare` gives. A
 * collator would not do: two ICU builds order Han differently, and each side compares the other's
 * hashes (`tests/fixtures/project-graph-hash-cases.json`).
 */
const compareCodeUnits = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const GRAPH_ARRAY_KEYS = Object.freeze([
  "domains",
  "capabilities",
  "elements",
  "dependencies",
  "depends_on",
  "relates",
  "contains",
  "describes",
  "broader",
]);

interface ProjectSourceGraphDoc {
  slug: string;
  frontmatter?: Record<string, unknown>;
}

interface CanonicalDoc {
  slug: string;
  kind: string;
  title: string;
  graph: Record<string, string | string[]>;
}

function nonBlank(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const values = value.map(nonBlank).filter((entry): entry is string => entry !== null);
  return [...new Set(values)].sort(compareCodeUnits);
}

function canonicalDoc(doc: ProjectSourceGraphDoc): CanonicalDoc {
  const frontmatter: Record<string, unknown> = doc?.frontmatter && typeof doc.frontmatter === "object"
    ? doc.frontmatter
    : {};
  const graph: CanonicalDoc["graph"] = {};
  const domain = nonBlank(frontmatter.domain);
  if (domain) graph.domain = domain;
  const path = nonBlank(frontmatter.path);
  if (path) graph.path = path.replaceAll("\\", "/").replace(/^\.\//, "");
  for (const key of GRAPH_ARRAY_KEYS) {
    const values = stringArray(frontmatter[key]);
    if (values.length > 0) graph[key] = values;
  }
  return {
    slug: String(doc.slug),
    kind: nonBlank(frontmatter.kind) ?? "",
    title:
      nonBlank(frontmatter.title)
      ?? nonBlank(frontmatter.name)
      ?? String(doc.slug),
    graph,
  };
}

/**
 * Semantic change detector for one project's ontology documents. Callers own
 * containment; this owns the canonicalization, byte-identical to the Rust server's:
 * slugs and relation lists in UTF-16 code-unit order, so no locale or ICU version moves it.
 */
export function buildProjectSourceGraphHash(
  projectSlug: string,
  docs: readonly ProjectSourceGraphDoc[],
): string {
  const canonical = [...docs]
    .filter((doc) => doc && typeof doc.slug === "string" && doc.slug.length > 0)
    .map(canonicalDoc)
    .sort((a, b) => compareCodeUnits(a.slug, b.slug));
  const value = JSON.stringify({ version: 1, projectSlug, docs: canonical });
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `project-graph-v1:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
