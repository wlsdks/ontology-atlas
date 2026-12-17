/**
 * Setup file for `write-recorded-answers.mjs`: wraps the palette's ranker and the question desk's
 * search so every call the existing unit tests make is written down, arguments and answer, for the
 * Rust tests to ask again. Only the recording run loads it.
 */
import { appendFileSync } from 'node:fs';
import { afterAll, vi } from 'vitest';

const OUT = process.env.DOCUMENT_SEARCH_CALLS;
const calls: unknown[] = [];

/** Maps, sets and documents as plain JSON; a document keeps what the two searches read of it. */
function plain(value: unknown): unknown {
  if (value instanceof Map) return { map: [...value].map(([key, item]) => [plain(key), plain(item)]) };
  if (value instanceof Set) return { set: [...value].map(plain) };
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    if ('slug' in object && 'frontmatter' in object && 'linksOut' in object) {
      const frontmatter = (object.frontmatter ?? {}) as Record<string, unknown>;
      const display = Object.entries(frontmatter).filter(([key]) => /^display_[a-z]{2}$/.test(key));
      return {
        doc: {
          slug: object.slug, path: object.path, title: object.title,
          description: object.description ?? null, definitionPreview: object.definitionPreview ?? null,
          tags: object.tags, hasKind: Boolean(frontmatter.kind), display,
        },
      };
    }
    return Object.fromEntries(Object.entries(object).map(([key, item]) => [key, plain(item)]));
  }
  return value;
}

function recorded<Module extends Record<string, unknown>>(module: Module, file: string, names: readonly string[]): Module {
  const wrapped: Record<string, unknown> = { ...module };
  for (const name of names) {
    const original = module[name];
    if (typeof original !== 'function') throw new Error(`${file} exports no ${name}`);
    wrapped[name] = (...args: unknown[]) => {
      const answer = original(...args);
      calls.push({ file, name, args: plain(args), answer: plain(answer) });
      return answer;
    };
  }
  return wrapped as Module;
}

vi.mock('/src/widgets/docs-vault/lib/search.ts', async (importOriginal) =>
  recorded(await importOriginal(), 'search', ['searchDocs', 'extractBodySnippet']));
vi.mock('/src/widgets/docs-vault/lib/body-index.ts', async (importOriginal) =>
  recorded(await importOriginal(), 'body-index', ['buildBodyEntry', 'stripFrontmatterBlock']));
vi.mock('/src/features/library/lib/questions/desk-search.ts', async (importOriginal) =>
  recorded(await importOriginal(), 'desk-search', [
    'questionTerms', 'matchedTermPiece', 'deskPageClaims', 'deskWordLeads', 'deskMeaningLeads', 'fuseDeskLeads',
    'searchDesk', 'planDeskSourceReads',
  ]));

afterAll(() => {
  if (OUT && calls.length > 0) appendFileSync(OUT, `${calls.map((call) => JSON.stringify(call)).join('\n')}\n`);
});
