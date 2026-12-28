import { analysesAnswer, askServeProgram, RECORD_FILES, recordAnswer } from '../../scripts/design/look/source-text-program.mjs';
import type { Analyses, OpenLines } from '@/shared/contract/vault';

import type { OperationFakes } from './fake-operations';

/** What the app answers `vault_open_lines` for a folder of these files. */
async function openLinesAnswer(files: readonly (readonly [path: string, content: string])[], locale: string): Promise<OpenLines> {
  const notes = files.filter(([path]) => /\.md$/.test(path) && !/^sources\/|(?:^|\/)\./.test(path)).map(([path, content]) => [path.slice(0, -'.md'.length), content]);
  const answered = await askServeProgram({ command: 'open_lines_in_texts', notes, locale });
  if ('error' in answered) throw answered.error;
  return answered.ok as OpenLines;
}

/** The reads of a folder's records, answered by the app's own Rust code from the files `textOf` holds. */
export const recordFakes = (textOf: (path: string) => string | undefined, paths: () => Iterable<string>): OperationFakes => ({
  ...Object.fromEntries((Object.keys(RECORD_FILES) as (keyof typeof RECORD_FILES)[])
    .map((command) => [command, () => recordAnswer(command, textOf(RECORD_FILES[command]))])),
  vault_analyses: () => analysesAnswer([...paths()].map((path) => [path, textOf(path) ?? ''])) as Promise<Analyses>,
  vault_open_lines: ({ locale }) => openLinesAnswer([...paths()].map((path) => [path, textOf(path) ?? ''] as const), locale),
});
