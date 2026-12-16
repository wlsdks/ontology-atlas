/**
 * A native save refused because the file is no longer the version it was made from: another
 * editor, a sync client or an agent wrote it after the app read it. The Rust writer checks the
 * file's bytes against the text the save was made from right before its rename and answers with
 * the vault conflict sentence the MCP server uses (`confined_files::VaultConflict`); this is that
 * answer as a value, so the vault's writers can raise their own conflict error with the slug they
 * know. `expectedMtime` is `NaN` when the save was checked by its text, which carries no time.
 */
export class ChangedOnDiskError extends Error {
  readonly relativePath: string;
  readonly expectedMtime: number;
  /** `NaN` when the file is gone. */
  readonly currentMtime: number;

  constructor(relativePath: string, expectedMtime: number, currentMtime: number, message: string) {
    super(message);
    this.name = 'ChangedOnDiskError';
    this.relativePath = relativePath;
    this.expectedMtime = expectedMtime;
    this.currentMtime = currentMtime;
  }
}

const CONFLICT_SENTENCE = /^Vault conflict: .*\(changed on disk\).* expectedMtime=(\S+) currentMtime=(\S+)\.$/s;

function textOf(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return '';
}

/** The refusal as a `ChangedOnDiskError`, or `null` when `error` is another failure. */
export function changedOnDiskErrorOf(error: unknown, relativePath: string): ChangedOnDiskError | null {
  const text = textOf(error);
  const match = CONFLICT_SENTENCE.exec(text);
  if (!match) return null;
  const reading = (value: string) => (value === 'null' ? Number.NaN : Number(value));
  return new ChangedOnDiskError(relativePath, reading(match[1]), reading(match[2]), text);
}
