import { useMemo } from "react";
import type { useTranslations } from "use-intl";

import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import type { LibrarySourceRow } from "@/entities/docs-vault";
import type { SourcePick } from "@/widgets/library-sources-overview";

/**
 * The folder or file type a row picked on the Sources home narrows the index list to. A pick belongs
 * to its folder and waits there for a return from another screen.
 */
export function useSourcePick({ workVaultScope, t }: {
  workVaultScope: string;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const [sourcePick, setSourcePick] = useArrivalMemory<SourcePick | null>(`${workVaultScope}:source-pick`, null);
  const sourceGroupFilter = useMemo(() => {
    if (!sourcePick) return null;
    const keys = new Set(sourcePick.keys);
    return {
      label: sourcePick.grouping === "folder" ? t("sourcesHome.listFolder", { folder: sourcePick.name }) : t("sourcesHome.listType", { type: sourcePick.name }),
      includes: (row: LibrarySourceRow) => keys.has(sourcePick.grouping === "type" ? `type:${row.format}` : row.folder ?? ""),
      onClear: () => setSourcePick(null),
    };
  }, [setSourcePick, sourcePick, t]);
  return { sourcePick, setSourcePick, sourceGroupFilter };
}
