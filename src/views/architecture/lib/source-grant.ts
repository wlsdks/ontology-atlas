/** A path's last name: the folder the person would look for in the picker. */
export function folderNameOf(path: string): string {
  return path.split(/[\\/]+/).filter(Boolean).pop() ?? path;
}

function withoutTrailingSeparators(path: string): string {
  return path.replace(/[\\/]+$/, '') || path;
}

/**
 * Whether the folder the person picked is another one than the binding names, so a read that is
 * still refused can say which folder this ontology folder reads. Paths compare as written: the picker
 * answers the real path, so a link in the binding's path is a difference this cannot see.
 */
export function pickedAnotherFolder(picked: string | null, boundRoot: string): boolean {
  if (picked === null) return false;
  return withoutTrailingSeparators(picked) !== withoutTrailingSeparators(boundRoot);
}
