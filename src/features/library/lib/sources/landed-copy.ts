import type { TauriSourceImportResult } from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";

/** A copy that now sits in `sources/`; a replaced note-vault copy reads as added, with no words of its own. */
export function hasLanded(status: TauriSourceImportResult["status"]): boolean {
  return isNewCopy(status) || status === "replaced";
}

/** A copy that was not there before, so taking it back leaves the folder as it was. */
export function isNewCopy(status: TauriSourceImportResult["status"]): boolean {
  return status === "added" || status === "renamed";
}
