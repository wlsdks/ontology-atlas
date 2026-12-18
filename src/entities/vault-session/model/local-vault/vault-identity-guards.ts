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

export function assertExpectedMtime(
  slug: string,
  expectedMtime: number | undefined,
  currentMtime: number,
): void {
  if (typeof expectedMtime === 'number' && currentMtime !== expectedMtime) {
    throw new VaultConflictError(slug, expectedMtime, currentMtime);
  }
}

/**
 * A save made from `expectedText` is refused unless the file still holds exactly that text: an
 * edit inside the clock's grain keeps the file's time, so a time cannot stand in for the text.
 * `expectedMtime` of the error is `NaN`, since no time was expected.
 */
export function assertExpectedText(
  slug: string,
  expectedText: string | undefined,
  current: { text: string; mtime: number },
): void {
  if (typeof expectedText === 'string' && current.text !== expectedText) {
    throw new VaultConflictError(slug, Number.NaN, current.mtime);
  }
}
