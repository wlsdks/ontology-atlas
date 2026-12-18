import { isWikiPage, type VaultDoc } from '@/entities/docs-vault';

/** Every source a wiki page names, which a round measures afresh before it judges the folder. */
export function citedSourcePaths(docs: readonly VaultDoc[]): string[] {
  const out = new Set<string>();
  for (const doc of docs) {
    if (!isWikiPage(doc)) continue;
    const value = doc.frontmatter.sources;
    const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    for (const path of list) if (typeof path === 'string' && path.trim()) out.add(path.trim());
  }
  return [...out];
}
