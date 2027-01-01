import { useCallback } from "react";
import { useTranslations } from "use-intl";

import type { OwnPlace } from "../../lib/git-place";

/** What one of the page's own places is called. `reading` is what the open folder's documents are here. */
export function usePlaceName(reading: "ontology" | "documents" | null): (place: OwnPlace) => string {
  const t = useTranslations("atlasGit");
  return useCallback(
    ({ kind }) => {
      if (kind === "ontology") return t(`tabs.${reading ?? "ontology"}`);
      if (kind === "agents") return t("agents.place");
      if (kind === "github") return t("github.place");
      return t(kind === "changes" ? "side.changes" : "side.history");
    },
    [t, reading],
  );
}
