/** The File System Access API signals absence by error name, not by returning null. */
export function isNotFoundError(error: unknown): boolean {
  return Boolean(
    error && typeof error === 'object' && 'name' in error && error.name === 'NotFoundError',
  );
}
