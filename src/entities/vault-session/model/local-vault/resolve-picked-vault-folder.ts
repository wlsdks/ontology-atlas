/**
 * Redirects a picked project root to its `atlas/` map when that child directory holds Markdown.
 * Both are required: otherwise an unrelated `atlas/` module would open an empty vault.
 * `redirected` exists so the screen says the map was opened.
 */
import { PROJECT_VAULT_DIR } from '@/shared/lib/vault-folder/project-vault-dir';

export interface PickedVaultResolution {
  rootPath: string;
  redirected: boolean;
}

export type ReadChildNames = (rootPath: string) => Promise<readonly string[] | null>;



export async function resolvePickedVaultFolder(
  pickedRootPath: string,
  readChildNames: ReadChildNames,
): Promise<PickedVaultResolution> {
  const stay: PickedVaultResolution = { rootPath: pickedRootPath, redirected: false };
  const root = pickedRootPath.replace(/[/\\]+$/, '');
  if (!root) return stay;
  const separator = root.includes('\\') && !root.includes('/') ? '\\' : '/';
  const candidate = `${root}${separator}${PROJECT_VAULT_DIR}`;

  let names: readonly string[] | null = null;
  try {
    names = await readChildNames(candidate);
  } catch {
    // Unreadable or absent: not a redirect, and not an error either. The person picked a folder that
    // can be opened on its own terms, and that is what happens.
    return stay;
  }
  if (names === null) return stay;
  // Markdown is what makes it a map. `.md` at the top level is the cheapest true signal — a vault
  // always has some, and a source folder named `atlas` normally does not.
  const holdsMarkdown = names.some((name) => name.toLowerCase().endsWith('.md'));
  if (!holdsMarkdown) return stay;

  return { rootPath: candidate, redirected: true };
}

/** A build manifest in the root: Git alone is not enough, since a vault is often a repository too. */
const CODE_PROJECT_MANIFESTS = new Set([
  'package.json', 'Cargo.toml', 'go.mod', 'pyproject.toml', 'setup.py', 'requirements.txt',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts',
  'Gemfile', 'composer.json', 'Package.swift', 'mix.exs', 'CMakeLists.txt', 'deno.json',
]);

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
  return rootEntryNames.some((name) => CODE_PROJECT_MANIFESTS.has(name) || /\.(sln|csproj)$/.test(name));
}
