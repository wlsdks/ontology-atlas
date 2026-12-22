import { useLocalVaultState } from "@/entities/vault-session";
import { contentsOfFolder } from "@/shared/lib/vault-folder/folder-contents";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";

/** The second tab's name, or `null` for a folder that holds nothing Atlas reads. */
export type ReadingTab = "ontology" | "documents" | null;

/** The open folder as the Git screen needs it: its path (`null` outside the app) and what its second tab reads. */
export function useOpenFolder(): { vaultPath: string | null; reading: ReadingTab } {
  const vault = useLocalVaultState("handle", "manifest");
  const { docCount, shape } = contentsOfFolder(vault.manifest);
  return {
    vaultPath: vault.handle ? (getTauriVaultRootPath(vault.handle) ?? null) : null,
    reading: docCount === 0 ? null : shape.map ? "ontology" : "documents",
  };
}
