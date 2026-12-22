import { readStoredText, writeStoredText } from "@/shared/lib/preferences/preference-storage/browser-storage";

export const DOCS_VAULT_LIST_COLLAPSED_KEY = "demo:docs-vault:list-collapsed";

export function readStoredListCollapsed(): boolean {
  return readStoredText(DOCS_VAULT_LIST_COLLAPSED_KEY) === "1";
}

export function storeListCollapsed(collapsed: boolean) {
  if (typeof window === "undefined") return;
  writeStoredText(DOCS_VAULT_LIST_COLLAPSED_KEY, collapsed ? "1" : "0");
}

export function shouldShowDogfoodVaultHint({
  dogfood,
  hasLocalManifest,
}: {
  dogfood: string | null | undefined;
  hasLocalManifest: boolean;
}): boolean {
  return dogfood === "1" && !hasLocalManifest;
}

export function shouldSwitchToDogfoodVault({
  dogfood,
  localVaultStatus,
  currentRootPath,
  dogfoodRootPath,
  dogfoodRootPaths,
}: {
  dogfood: string | null | undefined;
  localVaultStatus: string;
  currentRootPath: string | null | undefined;
  dogfoodRootPath: string;
  dogfoodRootPaths?: readonly string[];
}): boolean {
  const acceptedRootPaths = dogfoodRootPaths ?? [dogfoodRootPath];
  if (!currentRootPath) return false;
  return (
    dogfood === "1" &&
    localVaultStatus === "loaded" &&
    !acceptedRootPaths.includes(currentRootPath)
  );
}

export function shouldShowDesktopVaultWelcome({
  localVaultStatus,
  hasLocalManifest,
}: {
  localVaultStatus: string;
  hasLocalManifest: boolean;
}): boolean {
  return (
    !hasLocalManifest &&
    (localVaultStatus === "idle" ||
      localVaultStatus === "opening" ||
      localVaultStatus === "loading" ||
      // A folder that vanished or refused the restore leaves nothing to show but the chooser.
      localVaultStatus === "error")
  );
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
