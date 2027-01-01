/**
 * One definition shared by the create door and the open path, which sit in the same FSD layer.
 * Visible rather than a dot-folder, because hidden files do not get read.
 */
export const PROJECT_VAULT_DIR = 'atlas';

/** The project a map folder stands in by its place, `<project>/atlas` or `<project>/docs/ontology`; null anywhere else. */
export function projectAroundMap(mapPath: string): string | null {
  return /^(.*[^/\\])[/\\]+(?:atlas|docs[/\\]+ontology)[/\\]*$/.exec(mapPath)?.[1] ?? null;
}

const openedProjects = new Map<string, string>();

const withoutTrailingSlash = (path: string) => path.replace(/[/\\]+$/, '');

/** Notes the app's answer for a map as it opens: the project around it that the person opened too, or null. */
export function noteOpenedProject(mapPath: string, project: string | null): void {
  const key = withoutTrailingSlash(mapPath);
  if (project) openedProjects.set(key, project);
  else openedProjects.delete(key);
}

/** The project a map stands in, once the app has answered that the person opened it; null until then. */
export function openedProjectOf(mapPath: string): string | null {
  return openedProjects.get(withoutTrailingSlash(mapPath.trim())) ?? null;
}

/** The project a first map was asked for, and who fills it: an agent that reads the code, or the person by hand. */
export interface FirstMapAsked {
  project: string;
  by: 'agent' | 'hand';
}

/** Where the first map of an opened code folder goes: `beside` the code after a question, or `inside` where other files hold that name. `made`: it holds one. */
type FirstMapOfCode = 'beside' | 'inside' | 'made';

const codeFolders = new Map<string, FirstMapOfCode>();

/** Notes an opened folder that Rust found to be code itself, so a repository called `atlas` is never taken for the map of the folder above it. */
export function noteCodeFolder(path: string, firstMap: FirstMapOfCode = 'made'): void {
  codeFolders.set(withoutTrailingSlash(path), firstMap);
}

/** What Rust answered of the folder as it opened: code whose notes, if any, are samples and no map of it. */
export function isCodeWithoutMap(path: string): boolean {
  return (codeFolders.get(withoutTrailingSlash(path)) ?? 'made') !== 'made';
}

/** Whether a press that begins a map in the open folder asks first, and makes it in a folder of its own. */
export function firstMapGoesBeside(path: string): boolean {
  return codeFolders.get(withoutTrailingSlash(path)) === 'beside';
}

export function isNotedCodeFolder(path: string): boolean {
  return codeFolders.has(withoutTrailingSlash(path));
}

/** The folder a first map is made from: the project the map stands in, else the opened folder itself. */
export function firstMapSource(mapPath: string): string {
  return (isNotedCodeFolder(mapPath) ? null : projectAroundMap(mapPath)) ?? mapPath;
}

/** The code Harness reads before a connection is recorded: the opened project, or the opened folder when it is code itself. */
export function openedCodeOf(mapPath: string): string | null {
  return openedProjectOf(mapPath) ?? (isNotedCodeFolder(mapPath) ? mapPath : null);
}

/** Whether a first map is made from code; its README and other notes are then never what is offered to read. */
export function mapsCode(mapPath: string): boolean {
  return isNotedCodeFolder(mapPath) || projectAroundMap(mapPath) !== null;
}
