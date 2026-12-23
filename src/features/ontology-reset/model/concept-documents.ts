import { WIKI_DIR, WIKI_SOURCES_DIR } from '@/shared/lib/library/wiki-page-schema';
import { MAP_CONCEPT_KINDS } from '@/shared/lib/open-vault/validation-protocol';

export interface ResetCandidateDoc {
  path: string;
  frontmatter?: Record<string, unknown> | null;
}

const NARRATIVE_CONCEPT_KIND = 'document';

const KEPT_TOP_FOLDERS: ReadonlySet<string> = new Set([WIKI_DIR, WIKI_SOURCES_DIR, 'planning']);
/** Compared in lower case: a Mac or Windows disk opens `claude.md` where an agent asks for `CLAUDE.md`. */
const KEPT_ROOT_FILES: ReadonlySet<string> = new Set(['readme.md']);
/** An agent reads these in any folder it works in, not only at the root. */
const AGENT_INSTRUCTION_FILES: ReadonlySet<string> = new Set(['agents.md', 'claude.md']);

function isKeptPath(path: string): boolean {
  const segments = path.split('/');
  if (segments.some((segment) => segment.startsWith('.'))) return true;
  const name = segments.at(-1)!.toLowerCase();
  if (AGENT_INSTRUCTION_FILES.has(name)) return true;
  if (segments.length === 1) return KEPT_ROOT_FILES.has(name);
  return KEPT_TOP_FOLDERS.has(segments[0]!);
}

function isConceptKind(kind: unknown): boolean {
  if (typeof kind !== 'string') return false;
  const trimmed = kind.trim();
  return (MAP_CONCEPT_KINDS as readonly string[]).includes(trimmed) || trimmed === NARRATIVE_CONCEPT_KIND;
}

export function conceptDocumentPaths(docs: ReadonlyArray<ResetCandidateDoc>): string[] {
  return docs
    .filter((doc) => doc.path.endsWith('.md') && !isKeptPath(doc.path) && isConceptKind(doc.frontmatter?.kind))
    .map((doc) => doc.path);
}
