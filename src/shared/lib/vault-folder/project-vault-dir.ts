/**
 * One definition shared by the create door and the open path, which sit in the same FSD layer.
 * Visible rather than a dot-folder, because hidden files do not get read.
 */
export const PROJECT_VAULT_DIR = 'atlas';

/** The project a map folder stands in by its place, `<project>/atlas` or `<project>/docs/ontology`; null anywhere else. */
export function projectAroundMap(mapPath: string): string | null {
  return /^(.*[^/\\])[/\\]+(?:atlas|docs[/\\]+ontology)[/\\]*$/.exec(mapPath)?.[1] ?? null;
}

const codeFolders = new Set<string>();

/** Notes an opened folder that Rust found to be code itself, so a repository called `atlas` is never taken for the map of the folder above it. */
export function noteCodeFolder(path: string): void {
  codeFolders.add(path.replace(/[/\\]+$/, ''));
}

export function isNotedCodeFolder(path: string): boolean {
  return codeFolders.has(path.replace(/[/\\]+$/, ''));
}

/** The folder a first map is made from: the project the map stands in, else the opened folder itself. */
export function firstMapSource(mapPath: string): string {
  return (isNotedCodeFolder(mapPath) ? null : projectAroundMap(mapPath)) ?? mapPath;
}

/** Whether a first map is made from code; its README and other notes are then never what is offered to read. */
export function mapsCode(mapPath: string): boolean {
  return isNotedCodeFolder(mapPath) || projectAroundMap(mapPath) !== null;
}
