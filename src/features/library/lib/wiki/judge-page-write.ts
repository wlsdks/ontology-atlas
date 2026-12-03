import {
  WIKI_DIR,
  buildWikiNodeIndex,
  validateWikiPage,
  type WikiNodeEntry,
  type WikiNodeIndex,
} from "@/shared/lib/library/wiki-page-schema";

import { proposedPageText } from "@/shared/lib/agent-writes/proposed-page-text";

import type { WikiTemplateProblem } from "./describe-wiki-problem";

export { proposedPageText };

/**
 * Judges a wiki page on the text the tool would leave; a non-wiki page or an inapplicable edit gives
 * `null`.
 */

export interface PageWriteVerdict {
  /** Vault-relative `wiki/<slug>.md`. */
  path: string;
  ok: boolean;
  /** Findings with `detail`, so the card can say them in the reader's language. */
  problems: ReadonlyArray<WikiTemplateProblem>;
  text: string;
  /** The page as it is now, `null` for a new page or one this judgement could not read. */
  before: string | null;
}

/** The three facts of a permission request this judgement reads; the card owns the rest. */
export interface PageWriteRequest {
  filePath: string | null;
  rawInput: Record<string, unknown>;
  toolKind: string | null;
}

export interface JudgePageWriteInput {
  request: PageWriteRequest;
  /** The open folder, absolute. */
  vaultRoot: string;
  /** Page text as it is now, by `wiki/<slug>` slug, for edits. */
  currentText: (slug: string) => string | null;
  /** Every raw source path in the folder, so a citation naming a missing file is reported. */
  knownSources: Iterable<string>;
  /**
   * Every document in the folder (`wikiNodeIndexOfDocs`), so a `describes:` entry naming no concept
   * is reported. Required: a write judged without it would let a broken link through.
   */
  nodes: WikiNodeIndex;
}

/** The index `nodes` takes, from the folder's documents; build it once per folder, not per write. */
export function wikiNodeIndexOfDocs(
  docs: Iterable<{ slug: string; frontmatter: Record<string, unknown> }>,
): WikiNodeIndex {
  const entries: WikiNodeEntry[] = [];
  for (const doc of docs) entries.push({ slug: doc.slug, kind: doc.frontmatter.kind, alias: doc.frontmatter.slug });
  return buildWikiNodeIndex(entries);
}


/** `wiki/<slug>.md` when the path is a Markdown file under the vault's wiki folder. */
export function wikiPagePathOf(filePath: string | null, vaultRoot: string): string | null {
  if (!filePath || !vaultRoot) return null;
  const root = vaultRoot.replace(/\/+$/, "");
  if (!filePath.startsWith(`${root}/`)) return null;
  const relative = filePath.slice(root.length + 1);
  if (!relative.startsWith(`${WIKI_DIR}/`) || !relative.endsWith(".md")) return null;
  return relative;
}

export function judgePageWrite({
  request,
  vaultRoot,
  currentText,
  knownSources,
  nodes,
}: JudgePageWriteInput): PageWriteVerdict | null {
  if (request.toolKind === "read") return null;
  const path = wikiPagePathOf(request.filePath, vaultRoot);
  if (!path) return null;
  const slug = path.replace(/\.md$/, "");
  const before = currentText(slug);
  const proposed = proposedPageText(request.rawInput, before);
  if (proposed === null) return null;
  const { ok, problems } = validateWikiPage(proposed, { knownSources, nodes });
  return { path, ok, problems, text: proposed, before };
}
