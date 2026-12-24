import { analysesAnswer, RECORD_FILES, recordAnswer } from '../../scripts/design/look/source-text-program.mjs';
import type { Analyses } from '@/shared/contract/vault';

import type { OperationFakes } from './fake-operations';

/** The reads of a folder's records, answered by the app's own Rust code from the files `textOf` holds. */
export const recordFakes = (textOf: (path: string) => string | undefined, paths: () => Iterable<string>): OperationFakes => ({
  ...Object.fromEntries((Object.keys(RECORD_FILES) as (keyof typeof RECORD_FILES)[])
    .map((command) => [command, () => recordAnswer(command, textOf(RECORD_FILES[command]))])),
  vault_analyses: () => analysesAnswer([...paths()].map((path) => [path, textOf(path) ?? ''])) as Promise<Analyses>,
});
