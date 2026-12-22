import { useTranslations } from "use-intl";

import { Checkbox, controlClass } from "@/shared/ui";

/** Over the list: every tick at once, and the view of only what does not go in. */
export function FilesHeading({ ticked, leftOut, isLeftOutOnly, onToggleAll, onLeftOutOnly }: {
  ticked: number;
  leftOut: number;
  isLeftOutOnly: boolean;
  onToggleAll: () => void;
  onLeftOutOnly: (only: boolean) => void;
}) {
  const t = useTranslations("atlasGit");
  return (
    <div className="flex h-10 shrink-0 items-center gap-3 border-b border-[color:var(--color-divider)]">
      <Checkbox
        aria-label={t("files.tickAll")}
        data-testid="git-tick-all"
        checked={leftOut === 0}
        indeterminate={ticked > 0 && leftOut > 0}
        onChange={onToggleAll}
      />
      <h2 className="shrink-0 text-body font-[var(--font-weight-emphasis)] whitespace-nowrap text-[color:var(--color-text-primary)]">{t("files.title")}</h2>
      {(ticked > 0 && leftOut > 0) || isLeftOutOnly ? (
        <button
          type="button"
          data-testid="git-left-out-only"
          onClick={() => onLeftOutOnly(!isLeftOutOnly)}
          className={controlClass({ shape: "link", size: "lg", tone: "secondary", underline: "rest", hoverInk: "strong", className: "ml-auto block min-w-0 truncate" })}
        >
          {isLeftOutOnly ? t("files.showAll") : t("files.showLeftOut", { count: leftOut })}
        </button>
      ) : null}
    </div>
  );
}
