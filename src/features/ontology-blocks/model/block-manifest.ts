import { compareText } from '@/shared/lib/locale-text/text-order';


/**
 * The block's one non-Markdown file, a calling card of where it came from; a node is named by
 * `urn:uuid:<uid>`.
 */
export const BLOCK_MANIFEST_FILENAME = 'block-manifest.json';
export const BLOCK_MANIFEST_SCHEMA_VERSION = 2;

interface BlockManifestNode {
  uid: string;
  urn: string;
  slug: string;
  kind: string;
  title: string;
}

export interface BlockCensus {
  elementCount: number;
  capabilityCount: number;
  depth: number;
}

export interface BlockManifest {
  schemaVersion: number;
  blockName: string;
  sourceProject: string;
  exportedAt: string;
  census: BlockCensus;
  nodes: BlockManifestNode[];
}

export interface BuildBlockManifestInput {
  blockName: string;
  sourceProject: string;
  exportedAt: string;
  census: BlockCensus;
  nodes: { uid: string; slug: string; kind: string; title: string }[];
}

const NODE_UID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A node's identity outside its vault, so renaming a slug mints no new one; `null` for no valid uid. */
function nodeUrn(uid: string): string | null {
  return NODE_UID_RE.test(uid) ? `urn:uuid:${uid}` : null;
}

export function buildBlockManifest(input: BuildBlockManifestInput): BlockManifest {
  const bySlug = new Map<string, BlockManifestNode>();
  const slugByUid = new Map<string, string>();
  for (const n of input.nodes) {
    const slug = n.slug.trim();
    if (!slug || bySlug.has(slug)) continue;
    const uid = typeof n.uid === 'string' ? n.uid.trim() : '';
    const urn = nodeUrn(uid);
    if (urn === null) {
      throw new Error(
        `Block manifest node "${slug}" requires a valid lowercase UUIDv4 \`uid\`.`,
      );
    }
    const priorSlug = slugByUid.get(uid);
    if (priorSlug && priorSlug !== slug) {
      throw new Error(`Block manifest UID "${uid}" is shared by "${priorSlug}" and "${slug}".`);
    }
    slugByUid.set(uid, slug);
    bySlug.set(slug, {
      uid,
      urn,
      slug,
      kind: n.kind,
      title: n.title,
    });
  }
  const nodes = [...bySlug.values()].sort((a, b) => compareText(a.slug, b.slug));
  return {
    schemaVersion: BLOCK_MANIFEST_SCHEMA_VERSION,
    blockName: input.blockName,
    sourceProject: input.sourceProject,
    exportedAt: input.exportedAt,
    census: input.census,
    nodes,
  };
}

/**
 * The lenient parser on the import side. A block import must work from the `.md` alone even
 * when the manifest is broken or absent (markdown is the source of truth), so failure
 * returns null.
 */
export function parseBlockManifest(raw: string): BlockManifest | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object') return null;
  const m = parsed as Record<string, unknown>;
  if (typeof m.blockName !== 'string' || typeof m.sourceProject !== 'string') return null;
  if (typeof m.exportedAt !== 'string' || m.schemaVersion !== BLOCK_MANIFEST_SCHEMA_VERSION) {
    return null;
  }
  const censusRaw =
    m.census !== null && typeof m.census === 'object'
      ? (m.census as Record<string, unknown>)
      : null;
  if (!censusRaw) return null;
  const census: BlockCensus = {
    elementCount: typeof censusRaw.elementCount === 'number' ? censusRaw.elementCount : 0,
    capabilityCount:
      typeof censusRaw.capabilityCount === 'number' ? censusRaw.capabilityCount : 0,
    depth: typeof censusRaw.depth === 'number' ? censusRaw.depth : 0,
  };
  const nodesRaw = Array.isArray(m.nodes) ? m.nodes : [];
  const nodes: BlockManifestNode[] = [];
  const seenUids = new Set<string>();
  const seenSlugs = new Set<string>();
  for (const n of nodesRaw) {
    if (n === null || typeof n !== 'object') continue;
    const node = n as Record<string, unknown>;
    if (typeof node.uid !== 'string' || typeof node.slug !== 'string' || typeof node.kind !== 'string') {
      return null;
    }
    const urn = nodeUrn(node.uid);
    if (
      urn === null ||
      (node.urn !== undefined && node.urn !== urn) ||
      seenUids.has(node.uid) ||
      seenSlugs.has(node.slug)
    ) {
      return null;
    }
    seenUids.add(node.uid);
    seenSlugs.add(node.slug);
    nodes.push({
      uid: node.uid,
      urn,
      slug: node.slug,
      kind: node.kind,
      title: typeof node.title === 'string' ? node.title : node.slug,
    });
  }
  return {
    schemaVersion: m.schemaVersion,
    blockName: m.blockName,
    sourceProject: m.sourceProject,
    exportedAt: m.exportedAt,
    census,
    nodes,
  };
}
