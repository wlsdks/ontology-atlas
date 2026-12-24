import { useTranslations } from "use-intl";

import type { SideName } from "../../model/side-names";

/** The words over a side, and beside them the branch or commit it comes from. */
export function useSideWords(): (side: SideName) => { title: string; name: string | null } {
  const t = useTranslations("atlasGit");
  return ({ says, name, already }) => ({
    title: says.key === "stopped.undoing" ? t(says.key, { commit: says.commit }) : t(says.key),
    name: already > 0 && name !== null ? t("stopped.sideHereMore", { name, count: already }) : name,
  });
}
