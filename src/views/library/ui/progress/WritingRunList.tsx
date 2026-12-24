import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import type { LibrarySourceRow } from "@/entities/docs-vault";
import { useWaitedLabel } from "@/features/work-run";
import { cn } from "@/shared/lib/cn";
import { holdFor } from "@/shared/lib/scheduling/delays";
import { MOTION } from "@/shared/motion";
import { Button } from "@/shared/ui";
import { RunningRing } from "@/shared/ui/agent-dock/chat-tool-row";
import { Sheet } from "@/shared/ui/marks/sheet";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";

import type { WritingScreen } from "../../model/progress/use-writing-list";
import { isWritingNow, type WritingRow } from "../../model/progress/writing-list";
import type { ContinueBlocked } from "../../model/sources/continue-batch";

/** A longer name gives way in its middle, so its end and its extension stay. */
const NAME_WHOLE = 44;
const NAME_END = 14;
const SETTLE_MS = MOTION.settle.duration * 1000;

/**
 * The Sources home while its wiki is written, and what the run left: one list, a row per source,
 * and each row turns into its page where it stands. Only the row being worked on has the ring.
 */
export function WritingRunList({ screen, agentName, blocked, chatBeside, onStop, onOpenRequest, onResume, onContinue, onAsk, onOpenPage }: {
  screen: WritingScreen;
  agentName: string;
  /** Null when the agent can write. */
  blocked: ContinueBlocked | null;
  /** The conversation stands beside the list, with the Stop of what it runs. */
  chatBeside: boolean;
  /** Null until the agent's turn can be stopped. */
  onStop: (() => void) | null;
  /** Shows the request the agent waits on, where it is answered. */
  onOpenRequest: () => void;
  onResume: (left: readonly LibrarySourceRow[]) => void;
  /** Writes the next sources of the folder. */
  onContinue: { count: number; press: () => void };
  onAsk: () => void;
  onOpenPage: (slug: string) => void;
}) {
  const t = useTranslations("library");
  const { list, since, more } = screen;
  const isRunning = isWritingNow(list);
  const time = useWaitedLabel(isRunning && !list.isAsking ? since : null) ?? "";
  const words = headWords(t, screen, { time, agent: agentName, chatBeside });
  let action: ReactNode = null;
  if (isRunning) {
    action = (
      <>
        {chatBeside ? null : <Button data-testid="library-writing-stop" size="md" variant="outline" disabled={onStop === null} onClick={onStop ?? undefined}>{t("writing.stop")}</Button>}
        {list.isAsking ? <Button data-testid="library-writing-request" size="md" onClick={onOpenRequest}>{t("writing.asking.open")}</Button> : null}
      </>
    );
  } else if (list.left.length > 0 || more > 0) {
    const label = list.left.length > 0 ? t("writing.resume", { count: list.left.length, written: list.written }) : t("progress.continue", { count: onContinue.count });
    action = blocked?.door ?? (
      <Button data-testid="library-writing-resume" size="md" disabled={blocked !== null} title={blocked?.reason} onClick={list.left.length > 0 ? () => onResume(list.left) : onContinue.press}>{label}</Button>
    );
  } else {
    action = <Button data-testid="library-writing-ask" size="md" variant="outline" onClick={onAsk}>{t("writing.ask")}</Button>;
  }
  return (
    <section aria-label={t("writing.aria")} data-testid="library-writing" data-phase={list.phase} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-180 px-10 pb-16 pt-10">
        <div className="flex items-start gap-6">
          <h2 data-testid="library-writing-title" aria-live="polite" className="min-w-0 flex-1 text-pretty break-keep text-display leading-display font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">
            {words.title}
          </h2>
          {/* The title sets this row's height, so a button that comes or goes moves nothing under it. */}
          <div className="flex h-7 flex-none items-center gap-2">{action}</div>
        </div>
        <p data-testid="library-writing-line" className="mt-2 flex min-w-0 items-baseline gap-2 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">
          <span className="min-w-0 text-pretty break-keep">{words.line}</span>
          {list.hasLineRing ? <span className="flex flex-none self-center"><RunningRing /></span> : null}
        </p>
        <ul className="mt-6 border-b border-[color:var(--color-divider)]">
          {list.rows.map((row) => <SourceToPageRow key={row.source.path} row={row} onOpenPage={onOpenPage} />)}
        </ul>
        {more > 0 ? (
          <p data-testid="library-writing-more" className="mt-4 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{t("writing.more", { count: more })}</p>
        ) : null}
      </div>
    </section>
  );
}

type LibraryT = ReturnType<typeof useTranslations<"library">>;

function headWords(t: LibraryT, { list, stopReason }: WritingScreen, { time, agent, chatBeside }: { time: string; agent: string; chatBeside: boolean }): { title: string; line: ReactNode } {
  const { phase, written, total, rows, left } = list;
  if (list.isAsking) return { title: t("writing.asking.title"), line: phase === "writing" ? t("writing.asking.writing", { total, written }) : t("writing.asking.reading") };
  switch (phase) {
    case "starting":
      return { title: t("writing.starting.title", { count: total - written }), line: t("writing.starting.line", { time }) };
    case "reading":
      return { title: t("writing.reading.title", { count: rows.length }), line: t("writing.reading.line", { time }) };
    case "writing":
      return {
        title: t("writing.pages.title", { total, written }),
        line: list.stray ? t("writing.pages.stray", { time, path: `${list.stray}.md` })
          : t(chatBeside ? "writing.pages.lineBeside" : "writing.pages.line", { time }),
      };
    case "done":
      if (left.length > 0) return { title: t("writing.some.title", { count: written }), line: t(written > 0 ? "writing.some.line" : "writing.some.none", { count: left.length }) };
      return written > 0 ? { title: t("writing.done.title", { count: written }), line: t("writing.done.line", { count: written }) } : { title: t("writing.covered.title"), line: t("writing.covered.line") };
    default: {
      const kept = [written > 0 ? t("writing.kept") : t("writing.keptNone"), list.wasCut ? t("writing.cut") : null].filter(Boolean).join(t("writing.join"));
      if (phase === "stopped") return { title: t("writing.stopped", { count: written }), line: kept };
      return {
        title: t("writing.failed", { count: written }),
        line: (
          <>
            <span data-testid="library-writing-reason" className="text-[color:var(--color-danger-text)]">
              {stopReason === "process_exited" ? t("answers.band.lost", { agent }) : t("writing.unfinished", { agent })}
            </span>
            {t("writing.join")}{kept}
          </>
        ),
      };
    }
  }
}

/** One source, then the page it became: the place, the height and the lines around it never change. */
function SourceToPageRow({ row, onOpenPage }: { row: WritingRow; onOpenPage: (slug: string) => void }) {
  const isPage = row.kind === "page";
  const shared = row.kind === "covered" ? row.page : null;
  const [leaving, setLeaving] = useState(false);
  const [wasPage, setWasPage] = useState(isPage);
  if (wasPage !== isPage) {
    setWasPage(isPage);
    setLeaving(isPage);
  }
  useEffect(() => (leaving ? holdFor(() => setLeaving(false), SETTLE_MS) : undefined), [leaving]);
  return (
    <li data-testid="library-writing-row" data-path={row.source.path} data-state={row.kind} className="grid h-16 grid-cols-1 border-t border-[color:var(--color-divider)]">
      {isPage ? (
        <button
          type="button"
          onClick={() => onOpenPage(row.page.slug)}
          title={row.page.title}
          className={cn(
            CELL, PRESS,
            leaving && "opacity-100 starting:opacity-0",
          )}
        >
          <Sheet variant="page" name={row.page.title} format={null} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{row.page.title}</span>
            {row.page.summary ? <span className="truncate text-body leading-body text-[color:var(--color-text-tertiary)]">{row.page.summary}</span> : null}
          </span>
        </button>
      ) : null}
      {!isPage && shared ? (
        <button type="button" onClick={() => onOpenPage(shared.slug)} title={shared.title} className={cn(CELL, PRESS)}>
          <SourceWords source={row.source} kind="covered" sharedPage={shared.title} hasRing={false} />
        </button>
      ) : null}
      {(isPage ? leaving : !shared) ? (
        <div inert={isPage} aria-hidden={isPage || undefined} className={cn(CELL, isPage && "pointer-events-none opacity-0 starting:opacity-100")}>
          <SourceWords source={row.source} kind={isPage ? "writing" : row.kind} hasRing={row.hasRing} />
        </div>
      ) : null}
    </li>
  );
}

const CELL = "col-start-1 row-start-1 flex min-w-0 items-center gap-3.5 transition-opacity duration-[var(--motion-settle)] ease-[var(--motion-ease)] motion-reduce:transition-none";
const PRESS = "text-left hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--color-indigo-focus-ring)]";

function SourceWords({ source, kind, sharedPage, hasRing }: {
  source: LibrarySourceRow;
  kind: Exclude<WritingRow["kind"], "page">;
  /** The title of the page a covered source was written into. */
  sharedPage?: string;
  hasRing: boolean;
}) {
  const t = useTranslations("library");
  const isNow = kind === "reading" || kind === "writing" || kind === "asking";
  const isBright = isNow || kind === "read" || kind === "covered";
  return (
    <>
      <Sheet variant="source" name={source.name} format={source.format} className={cn("transition-opacity duration-[var(--motion-fast)] motion-reduce:transition-none", isBright ? "opacity-100" : "opacity-50")} />
      <MiddleCutName
        path={source.path}
        keepEnd={NAME_END}
        wholeUpTo={NAME_WHOLE}
        testId="library-writing-name"
        className={cn("flex-1 text-body-lg leading-body-lg", isBright ? "text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-tertiary)]")}
      />
      <span className={cn("flex max-w-1/2 flex-none items-center gap-2 text-label leading-label", isNow ? "text-[color:var(--color-text-secondary)]" : "text-[color:var(--color-text-quaternary)]")}>
        {hasRing ? <RunningRing /> : null}
        {sharedPage === undefined ? t(`writing.row.${kind}`) : (
          <span className="flex min-w-0 whitespace-pre">
            {t.rich("writing.row.writtenInto", { page: () => <span className="min-w-0 truncate">{sharedPage}</span> })}
          </span>
        )}
      </span>
    </>
  );
}
