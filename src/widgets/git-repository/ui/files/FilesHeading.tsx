import type { ReactNode } from "react";
import { Search } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { Checkbox, Chip, controlClass } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { isNarrowed, NOT_NARROWED, type Narrowing } from "../../lib/narrowing";
import { LineCounts } from "./LineCounts";

/**
 * Over the list: every tick at once, the view of only what does not go in and, for a list longer than a
 * look, its narrowing, with one press that chooses exactly the files left in view.
 */
export function FilesHeading({ total, lines, ticked, leftOut, isLeftOutOnly, onToggleAll, onLeftOutOnly, only, narrowing, onNarrow, said = null, saidUnder = null, className }: {
  className?: string | null;
  /** All files in view, whichever go in, and their lines. */
  total: number;
  lines: { added: number; removed: number };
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
  /** What an act on these files came to, in place of their number and lines, so no row moves for it. */
  said?: ReactNode;
  saidUnder?: ReactNode;
}) {
  const t = useTranslations("atlasGit");
  const link = controlClass({ shape: "link", size: "lg", tone: "secondary", underline: "rest", hoverInk: "strong", className: "ml-2 block min-w-0 truncate" });
  const isInPart = narrowing !== null && isNarrowed(narrowing);
  const { text, documentsOnly } = narrowing ?? NOT_NARROWED;
  return (
    <div className={cn("shrink-0", className)}>
      <div className="flex h-8 items-center gap-2.5">
        <Checkbox
          tone="quiet"
          aria-label={t("files.tickAll")}
          data-testid="git-tick-all"
          checked={ticked > 0 && leftOut === 0}
          indeterminate={ticked > 0 && leftOut > 0}
          onChange={onToggleAll}
        />
        {said ?? (
          <>
            <h2 className="shrink-0 text-body font-[var(--font-weight-emphasis)] whitespace-nowrap text-[color:var(--color-text-primary)]">{t("history.fileCount", { count: total })}</h2>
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
            <LineCounts added={lines.added} removed={lines.removed} className="ml-auto pl-2 text-label" />
          </>
        )}
      </div>
      {saidUnder}
      {narrowing ? (
        <div className="flex items-center gap-2 pt-1 pb-2">
          <div className="relative min-w-0 flex-1">
            <Search aria-hidden size={ICON_SIZE.md} className="pointer-events-none absolute top-1/2 left-2.5 z-1 -translate-y-1/2 text-[color:var(--color-text-tertiary)]" />
            <Input
              type="search"
              size="md"
              aria-label={t("files.narrow")}
              placeholder={t("files.narrow")}
              data-testid="git-narrow"
              value={text}
              onChange={(event) => onNarrow({ text: event.target.value, documentsOnly })}
              className="[&_input]:pl-8 [&_input:placeholder-shown::-webkit-search-cancel-button]:hidden"
            />
          </div>
          {narrowing.hasOthers ? (
            <Chip size="md" active={documentsOnly} aria-pressed={documentsOnly} hoverInk="strong" data-testid="git-documents-only" onClick={() => onNarrow({ text, documentsOnly: !documentsOnly })} className="shrink-0">
              {t("files.documentsOnly")}
            </Chip>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
