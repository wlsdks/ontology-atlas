import { useTranslations } from "use-intl";

import type { LocalVaultState } from "@/entities/vault-session";
import { isMapCanvasRoute } from "@/shared/lib/navigation/nav-destination";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { WaitStage } from "@/shared/ui/status/wait-stage";

export interface VaultOpeningWords {
  name: string | null;
  map: boolean;
}

/** The folder's name once its read has started, and whether the screen it opens to is the map. */
export function vaultOpeningWords(
  vault: Pick<LocalVaultState, "status" | "handle" | "recentVaults">,
  pathname: string,
): VaultOpeningWords {
  return {
    name: vault.status === "opening" ? null : (vault.handle?.name ?? null),
    map: isMapCanvasRoute(pathname) && !lastReadFoundNoConcept(vault),
  };
}

function lastReadFoundNoConcept(vault: Pick<LocalVaultState, "status" | "handle" | "recentVaults">): boolean {
  if (vault.status !== "loading" || !vault.handle) return false;
  const rootPath = getTauriVaultRootPath(vault.handle);
  const record = rootPath ? vault.recentVaults.find((entry) => entry.desktopRootPath === rootPath) : undefined;
  return record?.conceptCount === 0 && (record.docCount ?? 0) > 0;
}

/** A folder that is opening says so: the map's orbit when it opens to the map, else its name. */
export function VaultOpeningStage({ name, map, delayed }: VaultOpeningWords & { delayed: boolean }) {
  const t = useTranslations("vaultSwitch");
  const tMapEntry = useTranslations("mapEntry");
  return map ? (
    <WaitStage mark="orbit" title={tMapEntry("mapComing")} detail={tMapEntry("loadingDetail")} delayed={delayed} />
  ) : (
    <WaitStage mark="reading" title={name ? t("openingNamed", { name }) : t("openingUnnamed")} delayed={delayed} />
  );
}
