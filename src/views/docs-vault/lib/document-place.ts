import type { FolderProject, VaultDoc } from '@/entities/docs-vault';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { isOntologyMapRenderableKind } from '@/shared/ui/ontology-node/map-kind-glyph';
import type { DocumentPlace } from '@/widgets/docs-vault';
import { topologyAddressForDoc } from './doc-addresses/topology-address-for-doc';

interface Folder {
  projects: readonly FolderProject[];
  docsBySlug: ReadonlyMap<string, VaultDoc>;
  /** What a name written in a document's facts leads to. */
  refSlugResolver: ReadonlyMap<string, string>;
  locale: string;
}

/** Where a document stands on the map; a capability or an element under its domain, a domain under its project. */
export function documentPlace(doc: VaultDoc, folder: Folder): DocumentPlace {
  const kind = mapKindOf(doc, folder.projects);
  if (kind === 'domain') return { kind, holder: named('project', projectNoteOf(doc, folder), folder.locale) };
  if (kind !== 'capability' && kind !== 'element') return { kind, holder: null };
  const domain = typeof doc.frontmatter?.domain === 'string' ? doc.frontmatter.domain.trim() : '';
  const note = domain ? folder.docsBySlug.get(folder.refSlugResolver.get(domain) ?? domain) : undefined;
  return { kind, holder: named('domain', note, folder.locale) ?? (domain ? { kind: 'domain', name: domain, slug: null } : null) };
}

/** The kind a document is drawn as on the map, or null for one that is not there. */
export function mapKindOf(doc: VaultDoc, projects: readonly FolderProject[]): DocumentPlace['kind'] {
  const kind = typeof doc.frontmatter?.kind === 'string' ? doc.frontmatter.kind.trim() : '';
  return isOntologyMapRenderableKind(kind) && topologyAddressForDoc(doc, projects) ? kind : null;
}

/** The one project that lists the domain, or the folder's only project; two that list it name neither. */
function projectNoteOf(domain: VaultDoc, { projects, docsBySlug, refSlugResolver }: Folder): VaultDoc | undefined {
  const notes = projects.flatMap(({ noteSlug }) => docsBySlug.get(noteSlug) ?? []);
  if (notes.length === 1) return notes[0];
  const listing = notes.filter(({ frontmatter }) => {
    const listed: unknown = frontmatter?.domains;
    return Array.isArray(listed) && listed.some((name) => typeof name === 'string' && (refSlugResolver.get(name) ?? name) === domain.slug);
  });
  return listing.length === 1 ? listing[0] : undefined;
}

function named(kind: 'project' | 'domain', note: VaultDoc | undefined, locale: string): DocumentPlace['holder'] {
  return note ? { kind, name: resolveLocaleDisplayName(note.frontmatter, locale, note.title), slug: note.slug } : null;
}
