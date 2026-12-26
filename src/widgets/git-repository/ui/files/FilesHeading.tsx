import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { Checkbox, Chip, controlClass } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";

import { isNarrowed, NOT_NARROWED, type Narrowing } from "../../lib/narrowing";

/**
 * Over the list: every tick at once, the view of only what does not go in and, for a list longer than a
 * look, its narrowing, with one press that chooses exactly the files left in view.
 */
export function FilesHeading({ ticked, leftOut, isLeftOutOnly, onToggleAll, onLeftOutOnly, only, narrowing, onNarrow, className }: {
  className?: string | null;
  /** Of the files the narrowing leaves in view. */
  ticked: number;
  leftOut: number;
  isLeftOutOnly: boolean;
  onToggleAll: () => void;
  onLeftOutOnly: (only: boolean) => void;
  /** Chooses the files in view and no other; `null` where that would change nothing. */
  only: { count: number; onPress: () => void } | null;
  /** `null` where all files are seen at one look. */
  narrowing: (Narrowing & { hasOthers: boolean }) | null;
  onNarrow: (narrowing: Narrowing) => void;
}) {
  const t = useTranslations("atlasGit");
  const link = controlClass({ shape: "link", size: "lg", tone: "secondary", underline: "rest", hoverInk: "strong", className: "ml-auto block min-w-0 truncate" });
  const isInPart = narrowing !== null && isNarrowed(narrowing);
  const { text, documentsOnly } = narrowing ?? NOT_NARROWED;
  return (
    <div className={cn("shrink-0 border-b border-[color:var(--color-divider)]", className)}>
      <div className="flex h-10 items-center gap-3">
        <Checkbox
          aria-label={t("files.tickAll")}
          data-testid="git-tick-all"
          checked={ticked > 0 && leftOut === 0}
          indeterminate={ticked > 0 && leftOut > 0}
          onChange={onToggleAll}
        />
        <h2 className="shrink-0 text-body font-[var(--font-weight-emphasis)] whitespace-nowrap text-[color:var(--color-text-primary)]">{t("files.title")}</h2>
        {isInPart && !isLeftOutOnly ? (
          only ? (
            <button type="button" data-testid="git-tick-only" onClick={only.onPress} className={link}>
              {t("files.tickOnly", { count: only.count })}
            </button>
          ) : null
        ) : (ticked > 0 && leftOut > 0) || isLeftOutOnly ? (
          <button
            type="button"
            data-testid="git-left-out-only"
            onClick={() => onLeftOutOnly(!isLeftOutOnly)}
            className={link}
          >
            {isLeftOutOnly ? t("files.showAll") : t("files.showLeftOut", { count: leftOut })}
          </button>
        ) : null}
      </div>
      {narrowing ? (
        <div className="flex items-center gap-2 pb-3">
          <Input
            type="search"
            size="sm"
            aria-label={t("files.narrow")}
            placeholder={t("files.narrow")}
            data-testid="git-narrow"
            value={text}
            onChange={(event) => onNarrow({ text: event.target.value, documentsOnly })}
            className="min-w-0 flex-1 [&_input:placeholder-shown::-webkit-search-cancel-button]:hidden"
          />
          {narrowing.hasOthers ? (
            <Chip size="sm" active={documentsOnly} aria-pressed={documentsOnly} hoverInk="strong" data-testid="git-documents-only" onClick={() => onNarrow({ text, documentsOnly: !documentsOnly })} className="shrink-0">
              {t("files.documentsOnly")}
            </Chip>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
