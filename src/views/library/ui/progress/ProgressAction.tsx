import type { ReactNode } from "react";
import type { useTranslations } from "use-intl";

import { WorkGlyph } from "@/shared/motion/status-glyphs/WorkGlyph";
import { Button } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { ContinueBatch, ContinueBlocked } from "../../model/sources/continue-batch";

const BLOCKED_ID = "library-progress-blocked";

/**
 * The cell at the band's right: how far the request in flight is, the all-done line, or the Continue press
 * with who writes beside it and the work line under it. Pointing at or focusing Continue is reported
 * so the bar can show how far its sources would take it.
 */
export function ProgressAction({ complete, blocked, batch, running, agentName, workLine, onAimChange, t }: {
  complete: boolean;
  /** Null when Continue can run. */
  blocked: ContinueBlocked | null;
  batch: ContinueBatch;
  running: boolean;
  agentName: string | null;
  workLine: ReactNode | null;
  onAimChange: (aimed: boolean) => void;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  return (
    <div
      data-testid="library-progress-action"
      className="flex min-w-0 flex-col justify-between gap-y-1.5 flex-none @max-[60rem]:w-[17rem] @min-[60rem]:min-h-20 @min-[60rem]:w-[clamp(22.5rem,25vw,27.5rem)]"
    >
      {running ? (
        <p data-testid="library-progress-writing" aria-live="polite" className="flex min-h-10 items-center text-body-lg leading-body-lg tabular-nums text-[color:var(--color-text-primary)]">
          {t(batch.written === 0 ? "progress.reading" : "progress.writing", { count: batch.running.size, written: batch.written })}
        </p>
      ) : complete ? (
        <p data-testid="library-progress-done" className="flex min-h-10 items-center gap-2 text-body-lg leading-body-lg text-[color:var(--color-success-text-a94)]">
          <WorkGlyph phase="done" size={ICON_SIZE.md} />
          <span className="min-w-0 truncate">{t("progress.allDone")}</span>
        </p>
      ) : batch.next.length > 0 ? (
        /* The press, then who writes beside it; a note too long for the row takes the next line. */
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          {/* Where a door repairs the refusal, it stands in the press's place: the largest button would be a dead one. */}
          {blocked?.door ?? <Button
            size="md"
            data-testid="library-progress-continue"
            onClick={batch.start}
            onPointerEnter={() => onAimChange(true)}
            onPointerLeave={() => onAimChange(false)}
            onFocus={() => onAimChange(true)}
            onBlur={() => onAimChange(false)}
            disabled={blocked !== null}
            aria-describedby={blocked ? BLOCKED_ID : undefined}
            className="max-w-full"
          >
            <span className="min-w-0 truncate">{t("progress.continue", { count: batch.next.length })}</span>
          </Button>}
          {blocked ? (
            <p id={BLOCKED_ID} data-testid="library-progress-blocked" className="basis-full text-label leading-label text-[color:var(--color-text-tertiary)] text-pretty break-keep">
              {blocked.reason}
            </p>
          ) : batch.returned > 0 ? (
            <p
              title={t("progress.batchReturned", { count: batch.returned })}
              data-testid="library-progress-returned"
              className="min-w-0 basis-full truncate text-label leading-label text-[color:var(--color-text-tertiary)]"
            >
              {t("progress.batchReturned", { count: batch.returned })}
            </p>
          ) : (
            /* How many wait after this press is the Next to write panel's foot, so this line names who writes. */
            <p data-testid="library-progress-writer" className="min-w-0 truncate text-label leading-label text-[color:var(--color-text-tertiary)]">
              {agentName === null
                ? t("progress.writerAnyAgent")
                : t.rich("progress.writer", {
                    agent: agentName,
                    name: (chunks) => (
                      <span data-testid="library-progress-agent" className="font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]">
                        {chunks}
                      </span>
                    ),
                  })}
            </p>
          )}
        </div>
      ) : null}
      {/* A refused press needs the room for its whole reason, so the work line waits for the press to run. */}
      {blocked && !running ? null : workLine}
    </div>
  );
}
