import type { TauriSourceImportResult } from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";

/** A copy that now sits in `sources/`; a replaced note-vault copy reads as added, with no words of its own. */
export function hasLanded(status: TauriSourceImportResult["status"]): boolean {
  return status === "added" || status === "renamed" || status === "replaced";
}
