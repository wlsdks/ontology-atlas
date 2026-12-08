import type { ReactNode } from "react";
import type { useTranslations } from "use-intl";
import { FilePlus2 } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { ActionFeedbackGlyph, type ActionFeedbackState } from "@/shared/motion/status-glyphs/ActionFeedbackGlyph";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { FormatSheets } from "./FormatSheets";
import styles from "./library-start-stage.module.css";

type LibraryT = ReturnType<typeof useTranslations<"library">>;

/**
 * The one place files go. While files are dragged over the window its border takes the accent and
 * the sheets rise; on a short pane the sheets fold away and the area keeps its words and button.
 */
export function SourceDropArea({
  over,
  busy,
  onAddFiles,
  addFilesFeedback,
  line,
  t,
}: {
  over: boolean;
  busy: boolean;
  onAddFiles: () => void;
  addFilesFeedback: ActionFeedbackState;
  /** The running or finished copy's line, in place of the formats note. */
  line: ReactNode;
  t: LibraryT;
}) {
  return (
    <section
      data-testid="library-start-drop"
      data-over={over || undefined}
      aria-label={t("start.drop.title")}
      className={cn(
        styles.drop,
        "flex w-full flex-col items-center gap-3 rounded-panel border border-dashed px-6 pt-6 pb-5 text-center transition-[border-color,background-color] duration-[var(--motion-base)] ease-[var(--motion-ease)]",
        over
          ? "border-[color:var(--color-indigo-accent)] bg-[color:var(--color-indigo-a06)]"
          : "border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-1)]",
      )}
    >
      <FormatSheets raised={over} className={styles.dropSheets} />
      <p data-testid="library-start-drop-title" className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        {over ? t("start.drop.over") : t("start.drop.title")}
      </p>
      <div className="flex items-center gap-2 text-body text-[color:var(--color-text-tertiary)]">
        <span>{t("start.drop.or")}</span>
        <button
          type="button"
          onClick={onAddFiles}
          disabled={busy}
          data-testid="library-start-add-files"
          aria-busy={addFilesFeedback === "working" || undefined}
          className={controlClass({
            shape: "chip",
            size: "lg",
            tone: "strong",
            hoverSurface: "lift",
            hoverBorder: "strong",
            className: "gap-1.5",
          })}
        >
          <ActionFeedbackGlyph state={addFilesFeedback} icon={<FilePlus2 size={ICON_SIZE.sm} aria-hidden />} size={ICON_SIZE.sm} />
          {t("sources.add")}
        </button>
      </div>
      {line ?? (
        <p className="text-label text-[color:var(--color-text-tertiary)]">{t("start.drop.formats")}</p>
      )}
    </section>
  );
}
