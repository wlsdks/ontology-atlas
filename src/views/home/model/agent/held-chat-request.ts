const TRAILING_SEPARATORS = /[\\/]+$/;

/**
 * A request that names a folder waits until that folder is the one open, so a map still showing
 * the previous folder never takes it; a request that names none goes to whichever is open.
 */
export function isHeldChatRequestForOpenFolder(requestVaultRoot: string | null, openVaultPath: string | null): boolean {
  if (requestVaultRoot === null) return true;
  if (openVaultPath === null) return false;
  return requestVaultRoot.replace(TRAILING_SEPARATORS, "") === openVaultPath.replace(TRAILING_SEPARATORS, "");
}
