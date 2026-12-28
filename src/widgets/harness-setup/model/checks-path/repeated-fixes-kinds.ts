import type { VaultDoc } from '@/entities/docs-vault';
import { oneLine } from '@/shared/lib/agent-request/data-block';
import { compareText } from '@/shared/lib/locale-text/text-order';

const KIND_SCHEMA = 'repeated-fixes/v1';
const OVERVIEW_SCHEMA = 'repeated-fixes-overview/v1';
const FULL_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** One kind of problem the checks missed, as its page tells it. */
export interface MissedKind {
  /** The page's path in the ontology folder. */
  path: string;
  slug: string;
  title: string;
  /** Different fixes the page names by their full hash; Git is not asked about them. */
  times: number;
}

const LONGEST_NAME = 60;

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const shortName = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '');

const overviewOf = (docs: readonly VaultDoc[]) => docs.find((doc) => doc.frontmatter.repeated_fixes_schema === OVERVIEW_SCHEMA)?.frontmatter;
const orderOf = (docs: readonly VaultDoc[]) => listOf(overviewOf(docs)?.order);

/** Whether the agent has said which kind is the worst; it writes that last. */
export const isOrdered = (docs: readonly VaultDoc[]): boolean => orderOf(docs).length > 0;

/**
 * The kinds the pages hold, in the overview's order, the worst first; a page it does not name comes
 * after them, the most repeated first. Pages are known by their format. O(documents + kinds log kinds).
 */
export function missedKinds(docs: readonly VaultDoc[]): MissedKind[] {
  const order = orderOf(docs);
  const placeOf = new Map(order.map((name, index) => [name, index]));
  const place = (kind: MissedKind) => placeOf.get(shortName(kind.path)) ?? order.length;
  return docs
    .filter((doc) => doc.frontmatter.repeated_fixes_schema === KIND_SCHEMA)
    .map(({ path, slug, title, frontmatter }) => ({
      path,
      slug,
      title,
      times: new Set(listOf(frontmatter.fixes).filter((fix) => typeof fix === 'string' && FULL_HASH.test(fix))).size,
    }))
    .sort((a, b) => place(a) - place(b) || b.times - a.times || compareText(a.path, b.path));
}

/**
 * Who made the pages, as the overview names them, or null when it does not. The name joins a sentence
 * of Atlas's own, so one that is no short single line counts as none.
 */
export function foundBy(docs: readonly VaultDoc[]): string | null {
  const name = overviewOf(docs)?.found_by;
  const line = typeof name === 'string' ? oneLine(name) : '';
  return line === '' || line.length > LONGEST_NAME ? null : line;
}

/** An excerpt cut in the middle of a sentence, without that sentence; one that holds no whole sentence stays as it is. */
export function wholeSentences(excerpt: string): string {
  const text = excerpt.trim();
  if (!text.endsWith('…')) return text;
  const ends = [...text.matchAll(/[.!?](?=\s)|。/g)];
  const last = ends.at(-1);
  return last === undefined ? text : text.slice(0, last.index + 1);
}
