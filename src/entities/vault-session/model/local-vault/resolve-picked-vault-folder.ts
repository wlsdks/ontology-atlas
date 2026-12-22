/**
 * Redirects a picked project root to the map it already holds: `atlas/`, where the app makes one, or
 * `docs/ontology/`, where a map kept beside a project's documentation lives. A folder of either name
 * counts only by what is in it: otherwise an unrelated `atlas/` module would open an empty vault.
 * `redirected` exists so the screen says the map was opened.
 */
import { PROJECT_VAULT_DIR } from '@/shared/lib/vault-folder/project-vault-dir';

export interface PickedVaultResolution {
  rootPath: string;
  redirected: boolean;
}

/**
 * Every entry name of a folder inside the picked one (`''` for itself), its files included, or `null`
 * when it cannot be read. Asked of the picked folder, the one the person granted.
 */
export type ReadChildNames = (relativePath: string) => Promise<readonly string[] | null>;

/** A map has Markdown at its top level; a source folder named `atlas` normally does not. */
const holdsMarkdown = (names: readonly string[]) => names.some((name) => name.toLowerCase().endsWith('.md'));
const KIND_FOLDERS = new Set(['projects', 'domains', 'capabilities', 'elements']);

/** Where a project keeps its map, nearest first. Pages about an ontology also stand in `docs/ontology`, so there a folder of concepts decides. */
const PLACES: ReadonlyArray<{ path: readonly string[]; isMap: (names: readonly string[]) => boolean }> = [
  { path: [PROJECT_VAULT_DIR], isMap: holdsMarkdown },
  { path: ['docs', 'ontology'], isMap: (names) => holdsMarkdown(names) && names.some((name) => KIND_FOLDERS.has(name)) },
];

export async function resolvePickedVaultFolder(
  pickedRootPath: string,
  readChildNames: ReadChildNames,
): Promise<PickedVaultResolution> {
  const stay: PickedVaultResolution = { rootPath: pickedRootPath, redirected: false };
  const root = pickedRootPath.replace(/[/\\]+$/, '');
  if (!root) return stay;
  const separator = root.includes('\\') && !root.includes('/') ? '\\' : '/';
  const namesAt = async (path: readonly string[]) => {
    try {
      return await readChildNames(path.join('/'));
    } catch {
      // Unreadable or absent: not a redirect, and not an error either. The person picked a folder
      // that can be opened on its own terms, and that is what happens.
      return null;
    }
  };
  for (const { path, isMap } of PLACES) {
    // A project's own map, picked or reopened: a folder inside it with the same name is part of it.
    if (!root.endsWith(separator + path.join(separator))) continue;
    const own = await namesAt([]);
    // A code project that is itself called `atlas` has a README too, and its map stands inside it.
    if (own !== null && isMap(own) && !own.some(isCodeManifest)) return stay;
  }
  for (const { path, isMap } of PLACES) {
    const names = await namesAt(path);
    if (names !== null && isMap(names)) return { rootPath: [root, ...path].join(separator), redirected: true };
  }
  return stay;
}

/** A build manifest in the root: Git alone is not enough, since a vault is often a repository too. */
const CODE_PROJECT_MANIFESTS = new Set([
  'package.json', 'Cargo.toml', 'go.mod', 'pyproject.toml', 'setup.py', 'requirements.txt',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts',
  'Gemfile', 'composer.json', 'Package.swift', 'mix.exs', 'CMakeLists.txt', 'deno.json',
]);

function isCodeManifest(name: string): boolean {
  return CODE_PROJECT_MANIFESTS.has(name) || /\.(sln|csproj)$/.test(name);
}

/** Root entries that already make the folder a map: its concepts, its documents wiki, or the app's records. */
const MAP_ROOT_ENTRIES = new Set([
  'project.md', 'projects', 'domains', 'capabilities', 'elements', 'wiki', 'sources', '.ontology-atlas',
]);

/**
 * A picked folder that is code with no map of its own: its map belongs in `<project>/atlas`,
 * never among the code. Reads root entry names only.
 */
export function isCodeProjectWithoutMap(rootEntryNames: readonly string[]): boolean {
  if (rootEntryNames.some((name) => MAP_ROOT_ENTRIES.has(name))) return false;
  return rootEntryNames.some(isCodeManifest);
}
