/**
 * The vault files one MCP write will touch, read from its arguments, so the undo store can be asked
 * whether it copies every one of them before the write applies without a card. Null when the
 * arguments do not name them all: such a write waits on the card.
 */

const PROJECT_SOURCES = '.ontology-atlas/project-sources.json';
const PROJECT_MEANING = '.ontology-atlas/project-meaning.json';

/** A slug as a vault-relative Markdown path; either separator splits it, and no part may climb. */
function markdownPath(slug: unknown): string | null {
  if (typeof slug !== 'string') return null;
  const parts = slug.trim().split(/[\\/]/);
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null;
  return `${parts.join('/')}.md`;
}

function every(values: readonly unknown[]): string[] | null {
  const paths = values.map(markdownPath);
  return paths.length > 0 && paths.every((path): path is string => path !== null) ? [...new Set(paths)] : null;
}

function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map((row) => (row && typeof row === 'object' ? (row as Record<string, unknown>) : {})) : [];
}

export function writeTouchedPaths(name: string, args: Record<string, unknown>): string[] | null {
  switch (name) {
    case 'patch_concept':
      return args.patches === undefined ? every([args.slug]) : every(rows(args.patches).map((row) => row.slug));
    case 'add_concepts':
      return every(rows(args.concepts).map((row) => row.slug));
    case 'add_relations':
      return every(rows(args.relations).flatMap((row) => [row.from, row.to]));
    case 'finalize_project_meaning': {
      const node = every([args.projectSlug]);
      return node ? [...node, PROJECT_MEANING] : null;
    }
    case 'connect_project_source': {
      const node = every([args.projectSlug]);
      return node ? [...node, PROJECT_SOURCES] : null;
    }
    default:
      return null;
  }
}
