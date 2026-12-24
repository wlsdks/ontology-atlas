import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

import { controlClass } from "@/shared/ui";

/** A sentence over the files about the list itself, in line with their names. */
export function ListNotice({ children, onAgain, press = null, live = false }: { children: ReactNode; onAgain?: () => void; press?: { label: string; run: () => void } | null; live?: boolean }) {
  const t = useTranslations("atlasGit");
  const act = press ?? (onAgain ? { label: t("files.again"), run: onAgain } : null);
  return (
    <p role={live ? "status" : undefined} className="pt-3 pr-6 pb-1 pl-7 text-body break-words text-[color:var(--color-text-secondary)] @max-[1036px]/git:pl-6.5">
      {children}
      {act ? (
        <button
          type="button"
          onClick={act.run}
          className={controlClass({ shape: "link", size: "lg", tone: "secondary", underline: "rest", hoverInk: "strong", className: "ml-3" })}
        >
          {act.label}
        </button>
      ) : null}
    </p>
  );
}
