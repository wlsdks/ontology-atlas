import type { PageWriteRequest, PageWriteVerdict } from '@/features/library';
import type { HeldPageView } from '@/features/library/lib/wiki/wiki-judgement-protocol';

import { askServeProgram } from '../../scripts/design/look/source-text-program.mjs';

const SOURCES = 'sources/';

/**
 * `wiki_judge_page_write` over a folder held as text by path, answered by the Rust the app runs:
 * its Markdown files are the documents, every path under `sources/` a raw source. A failure gives
 * no verdict, as the app's client does.
 */
export function judgePageWriteThroughRust(files: () => Record<string, string>) {
  return async (vaultRoot: string, request: PageWriteRequest, held?: HeldPageView): Promise<PageWriteVerdict | null> => {
    const folder = files();
    const paths = Object.keys(folder);
    const answer = await askServeProgram({
      command: 'wiki_judge_page_write',
      request: { rootPath: vaultRoot, filePath: request.filePath, toolKind: request.toolKind, rawInput: request.rawInput, ...(held ? { held } : {}) },
      files: Object.fromEntries(paths.filter((path) => path.endsWith('.md') && !path.startsWith(SOURCES)).map((path) => [path, folder[path]])),
      sources: paths.filter((path) => path.startsWith(SOURCES)),
    });
    return 'ok' in answer ? (answer.ok as PageWriteVerdict | null) : null;
  };
}

/** What Rust finds in `text` written whole to `path`, in a folder holding only `sources`. */
export async function pageProblemsThroughRust(path: string, text: string, sources: readonly string[]): Promise<PageWriteVerdict['problems']> {
  const judge = judgePageWriteThroughRust(() => Object.fromEntries(sources.map((source) => [source, ''])));
  const verdict = await judge('/vault', { filePath: `/vault/${path}`, toolKind: null, rawInput: { content: text } });
  if (!verdict) throw new Error(`Rust gave no verdict on ${path}`);
  return verdict.problems;
}
