import { useMemo } from "react";
import { useLocale } from "use-intl";

import { useLocalVaultActions, useLocalVaultState } from "@/entities/vault-session";
import { resolveLocaleDisplayName } from "@/shared/lib/locale-text/locale-display-name";
import { contentsOfFolder } from "@/shared/lib/vault-folder/folder-contents";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";

/** The name of the sidebar's last place, or `null` for a folder that holds nothing Atlas reads. */
export type ReadingTab = "ontology" | "documents" | null;

/**
 * The open folder as the Git screen needs it: its path (`null` outside the app), what the sidebar's last place
 * reads, what its reader calls each document, by path in the folder, and the system's window to open another one.
 */
export function useOpenFolder(): { vaultPath: string | null; reading: ReadingTab; documentNames: ReadonlyMap<string, string>; pickAnother: () => void } {
  const locale = useLocale();
  const { open } = useLocalVaultActions();
  const vault = useLocalVaultState("handle", "manifest");
  const { docCount, shape } = contentsOfFolder(vault.manifest);
  const docs = vault.manifest?.docs;
  const documentNames = useMemo(
    () => new Map(docs?.map((doc) => [doc.path, resolveLocaleDisplayName(doc.frontmatter, locale, doc.title)])),
    [docs, locale],
  );
  return {
    vaultPath: vault.handle ? (getTauriVaultRootPath(vault.handle) ?? null) : null,
    reading: docCount === 0 ? null : shape.map ? "ontology" : "documents",
    documentNames,
    pickAnother: () => void open(),
  };
}
