/**
 * A path as a row draws it: the folders that lead to it, and its own name. Git lists an untracked
 * folder with a slash at its end, which belongs to the folder's name.
 */
export function pathName(path: string): { folder: string; name: string } {
  const cut = path.replace(/\/+$/, '').lastIndexOf('/') + 1;
  return { folder: path.slice(0, cut), name: path.slice(cut) };
}
