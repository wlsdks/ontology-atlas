import type { ReactNode } from "react";
import type { useTranslations } from "use-intl";
import { FolderOpen, ShieldCheck } from "lucide-react";

import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { hostFileManager } from "../../model/sources/file-manager";

type LibraryT = ReturnType<typeof useTranslations<"library">>;

/** Usage's Library rows: where sources live and what adding does, then when an agent reads one. */
export function LibraryUsageRows({ folderName, presses, t }: {
  folderName: string;
  /** What to do about it, for a folder whose page has no other place for these. */
  presses?: ReactNode;
  t: LibraryT;
}) {
  const fileManagerName = t("start.fileManagerName", { fileManager: hostFileManager() });
  const rows = [
    { id: "where", icon: FolderOpen, text: t("usage.where", { folder: folderName, fileManagerName }) },
    { id: "read", icon: ShieldCheck, text: t("usage.read") },
  ];
  return (
    <div data-testid="library-usage-rows" className="flex flex-col gap-3 border-t border-[color:var(--color-divider)] px-4 pt-3 pb-4 first:border-t-0">
      <ul className="flex flex-col gap-2.5">
        {rows.map(({ id, icon: Icon, text }) => (
          <li key={id} data-usage-row={id} className="flex gap-2.5 text-body text-[color:var(--color-text-secondary)]">
            <Icon size={ICON_SIZE.md} aria-hidden className="mt-0.5 flex-none text-[color:var(--color-text-tertiary)]" />
            <span>{text}</span>
          </li>
        ))}
      </ul>
      {presses ? <div className="flex flex-wrap items-center gap-2 pl-6">{presses}</div> : null}
    </div>
  );
}
