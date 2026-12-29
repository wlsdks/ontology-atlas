import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { buildMarkdown, markdownBody, parseFrontmatter } from "../../scripts/lib/frontmatter-codec.mjs";
import { codeMovedAfter } from "./code-moved-after";
import type { StubPathChange } from "./desktop-rail-arrival-harness";

/**
 * Vaults for the hex board specs: the product's own dogfood vault with the Git walk answered from
 * dates of its own (and the stale count the product's rule gives), and a
 * synthetic 300-capability vault for the far band.
 */

const REPO = path.resolve(import.meta.dirname, "../..");
const VAULT = path.join(REPO, "docs/ontology");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) walk(abs, out);
    else if (name.endsWith(".md")) out.push(abs);
  }
  return out;
}

/** The documents were all written on one day, and every third file of code changed after it, whatever history a checkout holds. */
const DOCUMENT_AT = "2026-03-02T00:00:00+00:00";
const CODE_BEFORE_IT = "2026-03-01T00:00:00+00:00";
const CODE_AFTER_IT = "2026-03-03T00:00:00+00:00";

export interface DogfoodVault {
  files: Record<string, string>;
  changes: Record<string, StubPathChange>;
  expectedStale: number;
  capabilities: number;
  domains: number;
}

/** `text` with no frontmatter list or relation note naming one of `slugs`: the board draws a named concept that has no document. */
function withoutNamed(text: string, slugs: ReadonlySet<string>): string {
  if (slugs.size === 0) return text;
  const { frontmatter } = parseFrontmatter(text);
  const isKept = (name: unknown) => typeof name !== "string" || !slugs.has(name);
  const trimmed = Object.entries(frontmatter).map(([key, value]) => {
    if (Array.isArray(value)) return [key, value.filter(isKept)];
    if (value !== null && typeof value === "object") return [key, Object.fromEntries(Object.entries(value).filter(([name]) => isKept(name)))];
    return [key, value];
  });
  return buildMarkdown({ frontmatter: Object.fromEntries(trimmed), body: markdownBody(text) });
}

/** `most` keeps the first capabilities by file name, so a board's size does not follow the vault's growth. */
export function dogfoodEvidenceVault({ most = Infinity }: { most?: number } = {}): DogfoodVault {
  const files: Record<string, string> = {};
  const docs: { kind: string; slug: string; path: string | null; elements: string[] }[] = [];
  const notes = walk(VAULT).map((abs) => path.relative(VAULT, abs)).sort();
  const left = new Set(notes.filter((rel) => rel.startsWith("capabilities/")).slice(most));
  const leftSlugs = new Set([...left].map((rel) => rel.replace(/\.md$/, "")));
  for (const rel of notes) {
    if (left.has(rel)) continue;
    const text = withoutNamed(readFileSync(path.join(VAULT, rel), "utf8"), leftSlugs);
    files[rel] = text;
    const data = parseFrontmatter(text).frontmatter;
    if (typeof data.kind !== "string" || typeof data.slug !== "string") continue;
    docs.push({
      kind: data.kind,
      slug: data.slug,
      path: typeof data.path === "string" ? data.path : null,
      elements: Array.isArray(data.elements) ? data.elements.filter((e): e is string => typeof e === "string") : [],
    });
  }
  const pathBySlug = new Map(docs.filter((d) => d.path).map((d) => [d.slug, d.path!]));
  const changes: Record<string, StubPathChange> = {};
  let codePaths = 0;
  const repoChange = (p: string): StubPathChange => {
    if (changes[p]) return changes[p]!;
    const abs = path.join(REPO, p);
    const exists = existsSync(abs);
    codePaths += 1;
    const lastChangedAt = codePaths % 3 === 0 ? CODE_AFTER_IT : CODE_BEFORE_IT;
    const change = { exists, isDir: exists && statSync(abs).isDirectory(), lastChangedAt: exists ? lastChangedAt : null };
    changes[p] = change;
    return change;
  };
  let expectedStale = 0;
  let capabilities = 0;
  let domains = 0;
  for (const doc of docs) {
    const docKey = `${doc.slug}.md`;
    changes[docKey] = { exists: true, isDir: false, lastChangedAt: DOCUMENT_AT };
    const paths = new Set<string>();
    if (doc.path) paths.add(doc.path);
    // The code of an element speaks for a concept only when the concept names none itself.
    else for (const e of doc.elements) {
      const p = pathBySlug.get(e);
      if (p) paths.add(p);
    }
    const isStale = codeMovedAfter(changes[docKey]!.lastChangedAt, [...paths].map(repoChange));
    if (doc.kind === "domain") domains += 1;
    if (doc.kind === "capability") {
      capabilities += 1;
      if (isStale) expectedStale += 1;
    }
  }
  return { files, changes, expectedStale, capabilities, domains };
}

/** `capabilities` capabilities over `domains` domains, unevenly, with a few elements and dependencies. */
export function syntheticVault(capabilities: number, domainCount: number): Record<string, string> {
  const files: Record<string, string> = {};
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const domainSlugs = Array.from({ length: domainCount }, (_, d) => `domains/synthetic-${letters[d]!.toLowerCase()}`);
  files["synthetic-project.md"] = `---\nslug: synthetic-project\nkind: project\ntitle: Synthetic project\ndisplay_ko: 합성 프로젝트\ndomains: [${domainSlugs.join(", ")}]\n---\n\nA synthetic project for the scale study.\n`;
  const capsOf = new Map<string, string[]>();
  for (let c = 0; c < capabilities; c++) {
    // Uneven: the first three domains take most of the load.
    const d = c < capabilities / 2 ? c % 3 : 3 + ((c * 7) % (domainCount - 3));
    const slug = `capabilities/synthetic-${String(c).padStart(3, "0")}`;
    (capsOf.get(domainSlugs[d]!) ?? capsOf.set(domainSlugs[d]!, []).get(domainSlugs[d]!)!).push(slug);
    const target = (c * 7919 + 13) % capabilities;
    const deps = c % 3 === 0 && target !== c ? [`capabilities/synthetic-${String(target).padStart(3, "0")}`] : [];
    files[`${slug}.md`] = `---\nslug: ${slug}\nkind: capability\ntitle: Synthetic capability ${c}\ndisplay_ko: 합성 역량 ${c}\ndomain: ${domainSlugs[d]}\ndependencies: [${deps.join(", ")}]\n---\n\nSynthetic capability ${c}.\n`;
  }
  domainSlugs.forEach((slug, d) => {
    files[`${slug}.md`] = `---\nslug: ${slug}\nkind: domain\ntitle: Synthetic domain ${letters[d]}\ndisplay_ko: 합성 도메인 ${letters[d]}\ncapabilities: [${(capsOf.get(slug) ?? []).join(", ")}]\n---\n\nSynthetic domain ${letters[d]}.\n`;
  });
  return files;
}
