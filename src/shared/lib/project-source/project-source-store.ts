import { readTauriProjectSourceBindings } from "@/shared/lib/vault-folder/native-vault/tauri-project-source";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import type { ProjectSourceBindings } from "./project-source-protocol";

/** Which code folder each project is bound to, as Rust reads the binding file of the open folder. */
export interface ProjectSourceStore {
  read(): Promise<ProjectSourceBindings>;
  list(projectSlug: string): Promise<ProjectSourceBindings>;
}

/** A folder the app did not open has no binding file to read. */
const NOTHING_BOUND: ProjectSourceBindings = { status: "missing", bindings: [], gone: [] };

export function createVaultFileProjectSourceStore(handle: FileSystemDirectoryHandle): ProjectSourceStore {
  const read = async () => {
    const vaultPath = getTauriVaultRootPath(handle);
    return (vaultPath ? await readTauriProjectSourceBindings(vaultPath) : null) ?? NOTHING_BOUND;
  };
  return {
    read,
    list: async (projectSlug) => {
      const { status, bindings, gone } = await read();
      const isOfProject = (record: { projectSlug: string }) => record.projectSlug === projectSlug;
      return { status, bindings: bindings.filter(isOfProject), gone: gone.filter(isOfProject) };
    },
  };
}
