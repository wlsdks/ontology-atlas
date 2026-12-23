import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';

/**
 * Thrown when the vault's `.md` changed outside the app and the user then saves from the GUI:
 * the guard against a silent overwrite. Same meaning as the MCP-side `VaultConflictError`.
 */
export class VaultConflictError extends Error {
  readonly slug: string;
  readonly expectedMtime: number;
  readonly currentMtime: number;
  constructor(slug: string, expectedMtime: number, currentMtime: number) {
    super(
      `Vault conflict — "${slug}" was modified externally between read and write.`,
    );
    this.name = 'VaultConflictError';
    this.slug = slug;
    this.expectedMtime = expectedMtime;
    this.currentMtime = currentMtime;
  }
}

/** The time of the version a person saw; without one nothing says what a write would replace, so it is not made. */
export function knownTime(expectedMtime: number | undefined): number {
  if (expectedMtime === undefined) throw new Error('The version this edit was made from is unknown, so nothing was written');
  return expectedMtime;
}

export function assertExpectedMtime(
  slug: string,
  expectedMtime: number | undefined,
  currentMtime: number,
): void {
  const seen = knownTime(expectedMtime);
  if (currentMtime !== seen) throw new VaultConflictError(slug, seen, currentMtime);
}

/**
 * A save made from `expectedText` is refused unless the file still holds exactly that text: an
 * edit inside the clock's grain keeps the file's time, so a time cannot stand in for the text.
 * `expectedMtime` of the error is `NaN`, since no time was expected.
 */
export function assertExpectedText(
  slug: string,
  expectedText: string,
  current: { text: string; mtime: number },
): void {
  // One reader keeps a byte order mark that another drops; it is no edit.
  if (withoutByteOrderMark(current.text) !== withoutByteOrderMark(expectedText)) {
    throw new VaultConflictError(slug, Number.NaN, current.mtime);
  }
}
