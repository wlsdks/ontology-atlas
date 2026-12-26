import {
  measureTauriProjectSource,
  pickTauriSourceDirectory,
  proposeTauriProjectSource,
  readTauriProjectSource,
} from "@/shared/lib/vault-folder/native-vault/tauri-project-source";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";

/** The app's own commands; a test answers with a reading the app gave. */
export interface ProjectSourceRuntime {
  pickRoot(title: string): Promise<string | null>;
  rootPathOf(handle: FileSystemDirectoryHandle): string | null;
  read: typeof readTauriProjectSource;
  propose: typeof proposeTauriProjectSource;
  measure: typeof measureTauriProjectSource;
}

export const projectSourceRuntime: ProjectSourceRuntime = {
  pickRoot: pickTauriSourceDirectory,
  rootPathOf: (handle) => getTauriVaultRootPath(handle) ?? null,
  read: readTauriProjectSource,
  propose: proposeTauriProjectSource,
  measure: measureTauriProjectSource,
};
