import { buildMarkdown, parseFrontmatter } from '../vault-document/frontmatter-codec.mjs';
import { compareText } from '../locale-text/compare-text';

type DocumentPatchPreview =
  | { status: 'unavailable'; reason: 'writer_minted_uid_required' }
  | { status: 'available'; frontmatter: Record<string, unknown>; body: string; markdown: string };

const GRAPH_ARRAY_KEYS = new Set([
  'domains', 'capabilities', 'elements', 'dependencies', 'depends_on',
  'relates', 'contains', 'describes', 'broader',
]);

function normalizeDocumentRelationRefs(values: readonly unknown[]): unknown[] {
  const seen = new Set<string>();
  const refs: string[] = [];
  const passthrough: unknown[] = [];
  for (const value of values) {
    if (typeof value !== 'string') { passthrough.push(value); continue; }
    const ref = value.trim();
    if (!ref || seen.has(ref)) continue;
    seen.add(ref); refs.push(ref);
  }
  refs.sort((left, right) => compareText(left, right));
  return [...refs, ...passthrough];
}

/**
 * Exact-byte preview of what the MCP update writer writes, rebuilt through the codec
 * as the writer does: comments and spacing normalize,
 * unknown fields and an untouched body survive. A writer-minted UID must be
 * supplied; nothing is invented or written.
 */
export function previewDocumentPatch({ rawBefore, frontmatterPatch, body, mintedUid }: {
  rawBefore: string;
  frontmatterPatch?: Record<string, unknown>;
  body?: string;
  mintedUid?: string;
}): DocumentPatchPreview {
  if (typeof rawBefore !== 'string') throw new Error('rawBefore must be a string.');
  if (frontmatterPatch !== undefined && (frontmatterPatch === null || typeof frontmatterPatch !== 'object' || Array.isArray(frontmatterPatch))) {
    throw new Error('frontmatterPatch must be an object when supplied.');
  }
  if (body !== undefined && typeof body !== 'string') throw new Error('body must be a string when supplied.');
  if (mintedUid !== undefined && (typeof mintedUid !== 'string' || !mintedUid.trim())) throw new Error('mintedUid must be a non-empty string when supplied.');
  const parsed = parseFrontmatter(rawBefore);
  const frontmatter: Record<string, unknown> = { ...parsed.frontmatter };
  for (const [key, value] of Object.entries(frontmatterPatch ?? {})) {
    if (value === null) delete frontmatter[key];
    else if (value !== undefined) frontmatter[key] = GRAPH_ARRAY_KEYS.has(key) && Array.isArray(value)
      ? normalizeDocumentRelationRefs(value) : value;
  }
  if (typeof frontmatter.kind === 'string' && frontmatter.kind.trim()
    && !(typeof frontmatter.uid === 'string' && frontmatter.uid.trim()) && mintedUid === undefined) {
    return { status: 'unavailable', reason: 'writer_minted_uid_required' };
  }
  if (mintedUid !== undefined) frontmatter.uid = mintedUid;
  const nextBody = body === undefined ? parsed.body : body;
  const repairedKeys = Object.entries(frontmatterPatch ?? {})
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
  return { status: 'available', frontmatter, body: nextBody, markdown: buildMarkdown({ frontmatter, body: nextBody, source: rawBefore, repairedKeys }) };
}
