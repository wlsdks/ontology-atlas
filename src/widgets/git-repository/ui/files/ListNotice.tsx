import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

import { controlClass } from "@/shared/ui";

/** A sentence over the files about the list itself, in line with their names. */
export function ListNotice({ children, onAgain, live = false }: { children: ReactNode; onAgain?: () => void; live?: boolean }) {
  const t = useTranslations("atlasGit");
  return (
    <p role={live ? "status" : undefined} className="pt-3 pr-6 pb-1 pl-7 text-body break-words text-[color:var(--color-text-secondary)] @max-[1036px]/git:pl-6.5">
      {children}
      {onAgain ? (
        <button
          type="button"
          onClick={onAgain}
          className={controlClass({ shape: "link", size: "lg", tone: "secondary", underline: "rest", hoverInk: "strong", className: "ml-3" })}
        >
          {t("files.again")}
        </button>
      ) : null}
    </p>
  );
}
