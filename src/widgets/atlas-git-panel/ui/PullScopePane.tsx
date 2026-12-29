import { ChevronRight } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { StateMark } from "@/shared/ui/marks/state-mark";
import { GIT_HEAD_LINE } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { CopyTranslate } from "../lib/translator";
import { ConceptGlyph } from "./ConceptGlyph";
import { LastFetch } from "./LastFetch";

const TAG =
  "inline-flex h-6 items-center gap-1.5 whitespace-nowrap text-label leading-label text-[color:var(--color-text-secondary)]";
const SHOWN_DOCUMENTS = 3;

/**
 * What Pull touches, drawn: the commits waiting on the remote, the whole repository Pull lands
 * in, this folder inside it with its uncommitted edits (Pull may refuse or conflict on them, so
 * nothing promises they are kept), and the files beside it that Atlas never opens
 * (only paths are known; nothing outside the folder is listed). Then the order after Pull.
 */
export function PullScopePane({
  t,
  upstream,
  behind,
  pulling,
  lastFetchMs,
  folderLabel,
  outsideFolder,
  documents,
  pendingCount,
  ahead,
}: {
  t: CopyTranslate;
  upstream: string;
  behind: number;
  pulling: boolean;
  /** When the counts were read from the remote; `null` when that is not known. */
  lastFetchMs: number | null;
  /** The folder as the repository names it (`atlas-vault/`). */
  folderLabel: string;
  /** The folder is a part of its repository, so Pull can change files beside it. */
  outsideFolder: boolean;
  documents: readonly { path: string; label: string; kind: string | null }[];
  pendingCount: number;
  ahead: number;
}) {
  const shown = documents.slice(0, SHOWN_DOCUMENTS);
  const toPush = ahead + (pendingCount > 0 ? 1 : 0);
  return (
    <div data-testid="atlas-git-pull-scope" className="git-fade-in flex min-h-0 flex-1 flex-col">
      <header className={cn(GIT_HEAD_LINE, "grid flex-none grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5 px-5 pt-3.5 pb-3.5")}>
        <h2 className="flex min-w-0 items-center gap-2.5 text-display leading-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          <StateMark shape="diamond" size={16} />
          <span className="min-w-0 truncate">
            {pulling ? t("track.pull.pullingFrom", { upstream }) : t("track.pull.title", { count: behind })}
          </span>
        </h2>
        {lastFetchMs !== null ? <span className="text-label leading-label text-[color:var(--color-text-tertiary)]"><LastFetch atMs={lastFetchMs} /></span> : null}
        <p className="col-start-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
          {t("track.pull.body", { upstream })}
        </p>
      </header>
      <div className="flex max-w-[760px] flex-col gap-5 px-5 py-6">
        <div aria-hidden className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3.5">
          <div className="flex flex-col gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
            <span className="font-mono">{upstream}</span>
            <span className="flex items-center gap-0">
              <i className="w-8 border-t border-dashed border-[color:var(--color-indigo-line-a90)]" />
              <StateMark shape="diamond" />
              <i className="w-20 border-t border-dashed border-[color:var(--color-indigo-line-a90)]" />
              <svg viewBox="0 0 10 10" className="size-2.5 text-[color:var(--color-indigo-line-a90)]">
                <path d="M1 1.5 8 5 1 8.5" fill="none" stroke="currentColor" strokeWidth={1.2} />
              </svg>
            </span>
            <span>{t("track.pull.commits", { count: behind })}</span>
          </div>
          <div className="flex min-w-0 flex-col gap-3 rounded-[var(--radius-card)] border border-dashed border-[color:var(--color-indigo-line-a54)] p-3.5">
            <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t("track.pull.whole")}</span>
            <div className={cn("grid gap-3.5", outsideFolder ? "grid-cols-2" : "grid-cols-1")}>
              <div className="flex min-w-0 flex-col gap-2.5 rounded-[var(--radius-chip)] border border-[color:var(--color-border-strong)] bg-[color:var(--color-panel)] p-3">
                <span className="truncate font-mono text-body text-[color:var(--color-text-secondary)]">{folderLabel}</span>
                {shown.map((document) => (
                  <span key={document.path} className="flex min-w-0 items-center gap-2 text-body text-[color:var(--color-text-secondary)]">
                    {document.kind ? <ConceptGlyph kind={document.kind} size={12} /> : <StateMark shape="hollow" />}
                    <span className="min-w-0 flex-1 truncate">{document.label}</span>
                    <span className="text-caption text-[color:var(--color-text-tertiary)]">{t("track.editedState")}</span>
                  </span>
                ))}
              </div>
              {outsideFolder ? (
                <div className="flex min-w-0 flex-col gap-1 rounded-[var(--radius-chip)] border border-dotted border-[color:var(--color-indigo-line-a32)] p-3">
                  <span className="text-body text-[color:var(--color-text-tertiary)]">{t("track.pull.outside")}</span>
                  <span className="text-caption leading-caption text-[color:var(--color-text-tertiary)]">{t("track.pull.outsideNote")}</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
        <section className="flex flex-col gap-2.5">
          <h3 className="text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {t("track.pull.after")}
          </h3>
          <p className="flex flex-wrap items-center gap-2.5 text-label text-[color:var(--color-text-tertiary)]">
            {pendingCount > 0 ? (
              <>
                <span className={TAG}>
                  <StateMark shape="hollow" size={11} />
                  {t("track.pull.afterCommit", { count: pendingCount })}
                </span>
                <ChevronRight size={ICON_SIZE.sm} aria-hidden className="flex-none" />
              </>
            ) : null}
            {toPush > 0 ? (
              <>
                <span className={TAG}>
                  <StateMark shape="half" size={11} />
                  {t("track.pull.afterPush", { count: toPush })}
                </span>
                <ChevronRight size={ICON_SIZE.sm} aria-hidden className="flex-none" />
              </>
            ) : null}
            <span className={cn(TAG, "text-[color:var(--color-text-primary)]")}>
              <StateMark shape="check" size={11} />
              {t("track.pull.afterSame", { upstream })}
            </span>
          </p>
        </section>
      </div>
    </div>
  );
}
