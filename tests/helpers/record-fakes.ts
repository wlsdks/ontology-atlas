import { RECORD_FILES, recordAnswer } from '../../scripts/design/look/source-text-program.mjs';
import type { OperationFakes } from './fake-operations';

/** The reads of a folder's records, answered by the app's own Rust code from the files `textOf` holds. */
export const recordFakes = (textOf: (path: string) => string | undefined): OperationFakes =>
  Object.fromEntries((Object.keys(RECORD_FILES) as (keyof typeof RECORD_FILES)[])
    .map((command) => [command, () => recordAnswer(command, textOf(RECORD_FILES[command]))]));
