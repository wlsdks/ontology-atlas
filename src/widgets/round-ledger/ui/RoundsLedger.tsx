import { Moon, Play } from "lucide-react";
import { useTranslations } from "use-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { checkedNothing, type RoundPassEntry, type RoundPassOutcome } from "@/entities/library-round";
import { WRITE_AGAIN_ADDRESS, undoneReasonKey } from "@/features/library-rounds";
import { Link } from '@/shared/ui/routing/link';
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { isOfTheAccount } from "@/shared/lib/agent-chat/talk/account-refusal";
import { cn } from "@/shared/lib/cn";
import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { badgeClass } from "@/shared/ui/badge-class";
import { controlClass } from "@/shared/ui/control-class";
import { FailureDetails } from "@/shared/ui/status/failure-details";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { Checkbox } from "@/shared/ui";

import { groupLedgerByDay, passDurationSeconds } from "../model/ledger-days";
import { ChangedLead, ChangedPages, FileChip, pagesToReview, pagesWritten } from "./ChangedSources";
import styles from "./rounds-ledger.module.css";

/**
 * Document passes on a time axis, newest first. A held pass is one quiet line; a pass that found,
 * wrote, refused or failed is a card naming its pages; sleep gaps are hatched bands on request.
 * Entries that arrive while the ledger is on screen enter with `atlasStatusIn`; those present at mount are still.
 */

/**
 * A minute and more reads in minutes; under a minute keeps seconds, because there the seconds are
 * the information.
 */
function useDurationWords() {
  const t = useTranslations("library.rounds");
  return (seconds: number) => seconds >= 60
    ? t("ledger.durationMinutes", { minutes: Math.round(seconds / 60) })
    : t("ledger.duration", { seconds });
}

const DOT: Record<Exclude<RoundPassOutcome, "asleep">, string> = {
  held: "h-1.5 w-1.5 bg-[color:var(--color-text-quaternary)]",
  rechecked: "h-2 w-2 bg-[color:var(--color-indigo-text-soft)]",
  reviewed: "h-2 w-2 bg-[color:var(--color-indigo-text-soft)]",
  stale: "h-2 w-2 bg-[color:var(--color-status-warning)]",
  redrafted: "h-2 w-2 bg-[color:var(--color-indigo-text-soft)]",
  refused: "h-2 w-2 bg-[color:var(--color-status-danger)]",
  failed: "h-2 w-2 bg-[color:var(--color-status-danger)]",
};

const OUTCOME_BADGE: Record<Exclude<RoundPassOutcome, "asleep" | "held">, string> = {
  rechecked: "border-[color:var(--color-indigo-line-a20)] bg-[color:var(--color-indigo-a06)] text-[color:var(--color-indigo-text-soft)]",
  reviewed: "border-[color:var(--color-indigo-line-a20)] bg-[color:var(--color-indigo-a06)] text-[color:var(--color-indigo-text-soft)]",
  stale: "border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-amber-source-a12)] text-[color:var(--color-amber-source-a90)]",
  redrafted: "border-[color:var(--color-indigo-line-a20)] bg-[color:var(--color-indigo-a06)] text-[color:var(--color-indigo-text-soft)]",
  refused: "border-[color:var(--color-danger-a32)] bg-[color:var(--color-danger-a12)] text-[color:var(--color-danger-text)]",
  failed: "border-[color:var(--color-danger-a32)] bg-[color:var(--color-danger-a12)] text-[color:var(--color-danger-text)]",
};

const ENTER = "motion-safe:animate-[atlasStatusIn_var(--motion-settle)_var(--motion-ease)_both]";

const TRIGGER_WORD = { manual: "ledger.manual", "catch-up": "ledger.catchUp", saved: "ledger.saved" } as const satisfies Record<Exclude<RoundPassEntry["trigger"], "clock">, string>;

const LEDGER_ROW = "grid grid-cols-[3.5rem_1rem_minmax(0,1fr)] items-start gap-x-3";

export const LANDED = "rounded-card bg-[color:var(--color-overlay-2)] outline-hidden";

/**
 * A ref that scrolls its element to the middle and focuses it, once per mount: a later render
 * of the same run never pulls the page back while the person reads on.
 */
export function useLandOnce(): (element: HTMLElement | null) => void {
  const landed = useRef(false);
  return useCallback((element: HTMLElement | null) => {
    if (!element || landed.current) return;
    landed.current = true;
    element.scrollIntoView({ block: "center" });
    element.focus({ preventScroll: true });
  }, []);
}

function LedgerColumns() {
  const t = useTranslations("library.rounds");
  return (
    <div data-testid="round-ledger-head" className={cn(LEDGER_ROW, styles.head)}>
      <span>{t("ledger.columnTime")}</span>
      <span />
      <span className="flex items-baseline justify-between gap-4"><span>{t("ledger.columnRound")}</span><span>{t("ledger.columnOutcome")}</span></span>
    </div>
  );
}

/** `wiki/payments-api.md` → `payments-api`: the name a person knows the page by. */
function pageName(path: string): string {
  return path.replace(/^wiki\//, "").replace(/\.md$/, "");
}

/** The newest run of each round: only its findings are still asked for. */
function newestRuns(entries: readonly RoundPassEntry[]): Set<string> {
  const newest = new Map<string, RoundPassEntry>();
  for (const entry of entries) {
    if (entry.outcome === "asleep") continue;
    const known = newest.get(entry.roundId ?? "");
    if (!known || Date.parse(entry.endedAt) >= Date.parse(known.endedAt)) newest.set(entry.roundId ?? "", entry);
  }
  return new Set([...newest.values()].map((entry) => entry.id));
}

/** A failed pass's own words, for its Details; `no-manifest` is a code this list words itself. */
const failureWords = (entry: RoundPassEntry) => (entry.outcome === "failed" && entry.summary && entry.summary !== "no-manifest" ? entry.summary : null);
const sourcesWritten = (entry: RoundPassEntry) => entry.written.filter((path) => !path.startsWith("wiki/"));

function WrittenFiles({ label, paths, nameOf }: { label: string; paths: readonly string[]; nameOf: (path: string) => string }) {
  if (paths.length === 0) return null;
  return (
    <div className="mt-3 min-w-0">
      <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{label}</p>
      <div className="mt-1 flex flex-wrap gap-1.5">{paths.map((path) => <FileChip key={path} path={path} label={nameOf(path)} />)}</div>
    </div>
  );
}

export interface RunningPass {
  roundId: string;
  roundName: string;
  startedAt: string;
  phase: "checking" | "agent";
}

function LiveRow({ running, locale }: { running: RunningPass; locale: string }) {
  const t = useTranslations("library.rounds");
  // The caller keys this component on `startedAt`, so a new pass is a new mount and the
  // counter starts from the initial value rather than being reset inside an effect.
  const [seconds, setSeconds] = useState(() => elapsedSeconds(running.startedAt));
  useEffect(() => {
    const timer = setInterval(() => setSeconds(elapsedSeconds(running.startedAt)), 1_000);
    return () => clearInterval(timer);
  }, [running.startedAt]);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  return (
    <ol className="relative" data-testid="round-ledger-live">
      <span aria-hidden className="absolute bottom-0 left-[calc(3.5rem+0.75rem+0.25rem-0.5px)] top-0 w-px bg-[color:var(--color-divider)]" />
      <li
        data-outcome="running"
        data-phase={running.phase}
        className={LEDGER_ROW}
      >
        <span className="py-1.5 text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">
          {time.format(new Date(running.startedAt))}
        </span>
        <span className="flex justify-center py-2">
          <Play size={ICON_SIZE.sm} className="text-[color:var(--color-indigo-text-soft)]" aria-hidden />
        </span>
        <p role="status" aria-live="polite" className="truncate py-1.5 text-body leading-body text-[color:var(--color-indigo-text-soft)]">
          {t("ledger.runningNow", {
            name: running.roundName,
            phase: running.phase === "agent" ? t("ledger.phaseAgent") : t("ledger.phaseChecking"),
            seconds,
          })}
        </p>
      </li>
    </ol>
  );
}

function elapsedSeconds(startedAt: string): number {
  const started = Date.parse(startedAt);
  return Number.isFinite(started) ? Math.max(0, Math.round((Date.now() - started) / 1000)) : 0;
}

export function RoundsLedger({
  entries,
  locale,
  titleFor,
  running = null,
  heading,
  landedRunId = null,
}: {
  entries: readonly RoundPassEntry[];
  locale: string;
  /**
   * The title a person knows a page by: a chip reading `meeting-notes-summary` names a file, not the
   * page. A page gone from the folder keeps its slug, which is still true.
   */
  titleFor?: (slug: string) => string;
  running?: RunningPass | null;
  heading?: ReactNode;
  landedRunId?: string | null;
}) {
  const t = useTranslations("library.rounds");
  const tAutomations = useTranslations("automations");
  const tFailure = useTranslations("agentTalk.trouble");
  const landOn = useLandOnce();
  const durationWords = useDurationWords();
  const failureSentence = useFailureSentence();
  const agentsDoor = <Link {...DESTINATION_ADDRESS.agents} className={controlClass({ shape: "link", size: "md", tone: "accent" })}>{t("ledger.openAgents")}</Link>;
  const [showSleep, setShowSleep] = useState(false);
  const sleepCount = entries.filter((entry) => entry.outcome === "asleep").length;
  const visibleEntries = showSleep ? entries : entries.filter((entry) => entry.outcome !== "asleep");
  const pageTitle = (slug: string) => titleFor?.(slug) ?? pageName(slug);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  const dayFormat = new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric" });

  const knownRef = useRef<Set<string> | null>(null);
  const [arrived, setArrived] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (knownRef.current === null) {
      knownRef.current = new Set(entries.map((entry) => entry.id));
      return;
    }
    const fresh = entries.filter((entry) => !knownRef.current?.has(entry.id)).map((entry) => entry.id);
    if (fresh.length === 0) return;
    for (const id of fresh) knownRef.current.add(id);
    setArrived((current) => new Set([...current, ...fresh]));
  }, [entries]);

  const newest = newestRuns(entries);
  const days = groupLedgerByDay(visibleEntries);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const dayLabel = (date: Date) =>
    date.getTime() === today.getTime() ? t("ledger.today") : date.getTime() === yesterday.getTime() ? t("ledger.yesterday") : dayFormat.format(date);

  return (
    <div role="group" aria-label={t("ledger.aria")} data-testid="round-ledger">
      <div className="mb-3 flex min-h-6 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {heading}
        {sleepCount > 0 ? (
          <Checkbox
            label={t("ledger.includeSleep", { count: sleepCount })}
            checked={showSleep}
            onChange={(event) => setShowSleep(event.target.checked)}
            data-testid="round-ledger-show-sleep"
          />
        ) : null}
      </div>
      <LedgerColumns />
      <div className="mt-2 flex flex-col gap-6">
        {running ? <LiveRow key={running.startedAt} running={running} locale={locale} /> : null}
        {days.map((day) => (
          <div key={day.key} data-ledger-day={day.key}>
            <h3 className="mb-2 text-caption leading-caption font-[var(--font-weight-strong)] uppercase tracking-[var(--tracking-caps-08)] text-[color:var(--color-text-quaternary)]">
              {dayLabel(day.date)}
            </h3>
            <ol className="relative">
              <span aria-hidden className="absolute bottom-0 left-[calc(3.5rem+0.75rem+0.25rem-0.5px)] top-0 w-px bg-[color:var(--color-divider)]" />
              {day.entries.map((entry) => (
                <li
                  key={entry.id}
                  ref={entry.id === landedRunId ? landOn : undefined}
                  tabIndex={entry.id === landedRunId ? -1 : undefined}
                  data-testid={`round-ledger-pass-${entry.id}`}
                  data-outcome={entry.outcome}
                  data-landed={entry.id === landedRunId ? "" : undefined}
                  className={cn(LEDGER_ROW, arrived.has(entry.id) && ENTER, entry.id === landedRunId && LANDED)}
                >
                  {entry.outcome === "asleep" ? (
                    <>
                      <span className="pt-2 text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">{time.format(new Date(entry.endedAt))}</span>
                      <span className="flex justify-center pt-2">
                        <Moon size={ICON_SIZE.sm} className="text-[color:var(--color-text-quaternary)]" aria-hidden />
                      </span>
                      {/* The card's inner pad and the held line's type step keep one text edge per column. */}
                      <div className="my-1 border-y border-dashed border-[color:var(--color-divider)] bg-[repeating-linear-gradient(135deg,var(--color-overlay-1)_0_6px,transparent_6px_12px)] px-[var(--card-pad)] py-1.5 text-body leading-body text-[color:var(--color-text-quaternary)]">
                        {t("ledger.asleep")} · {t("since.span", { from: time.format(new Date(entry.startedAt)), to: time.format(new Date(entry.endedAt)) })}
                      </div>
                    </>
                  ) : entry.outcome === "held" ? (
                    <>
                      <span className="py-1.5 text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">{time.format(new Date(entry.endedAt))}</span>
                      <span className="flex justify-center py-2.5">
                        <span className={cn("rounded-full", DOT.held)} />
                      </span>
                      <p className="truncate py-1.5 text-body leading-body text-[color:var(--color-text-tertiary)]">
                        {checkedNothing(entry) ? `${entry.roundName ?? ""} · ${t("ledger.nothingToCheck")}`
                          : t("ledger.heldLine", { name: entry.roundName ?? "", checked: t("ledger.checked", { count: entry.checked }) })}
                        {entry.trigger !== "clock" ? ` · ${t(TRIGGER_WORD[entry.trigger])}` : null}
                      </p>
                    </>
                  ) : (
                    <>
                      <span className="pt-3 text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">{time.format(new Date(entry.endedAt))}</span>
                      <span className="flex justify-center pt-[0.9rem]">
                        <span className={cn("rounded-full", DOT[entry.outcome])} />
                      </span>
                      <article className="my-1 rounded-card border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] p-[var(--card-pad)]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                            {entry.roundName}
                          </span>
                          <span className={badgeClass({ shape: "micro", className: cn("border", OUTCOME_BADGE[entry.outcome]) })}>
                            {entry.outcome === "stale"
                              ? t("outcome.stale", { count: entry.stale.length })
                              : entry.outcome === "redrafted"
                                ? t("outcome.redrafted", { count: pagesWritten(entry).length })
                                : entry.outcome === "rechecked"
                                  ? tAutomations("recheck.outcome")
                                  : t(`outcome.${entry.outcome}`)}
                          </span>
                          {/* "0 s" is not a duration a person can use, so a pass under a second names none. */}
                          <span className="text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">
                            {passDurationSeconds(entry) > 0 ? `${durationWords(passDurationSeconds(entry))} · ` : null}
                            {entry.agentTurns === 1 ? t("ledger.agentTurn") : t("ledger.noAgentTurn")}
                            {entry.trigger !== "clock" ? ` · ${t(TRIGGER_WORD[entry.trigger])}` : null}
                          </span>
                        </div>
                        <ChangedLead entry={entry} />
                        <p className="mt-1 text-body leading-body text-[color:var(--color-text-tertiary)]">
                          {entry.note === "cut-short" ? tAutomations("runCutShort") : entry.outcome === "failed" && entry.summary
                            ? entry.summary === "no-manifest" ? t("ledger.failedFolderNotRead") : failureSentence(entry.summary, t("ledger.failedError"), "other-program").sentence
                            : <>{t("ledger.checked", { count: entry.checked })}{entry.summary ? ` · ${entry.summary}` : null}</>}
                        </p>
                        <FailureDetails label={tFailure("details")} raw={failureWords(entry)} className="mt-1" />
                        {entry.undone?.length ? (
                          <p data-testid="round-ledger-undone" className="mt-2 text-body leading-body text-[color:var(--color-amber-source-a90)]">
                            {entry.undone.map((item) => `${item.action === "left" ? t("ledger.leftAsIs", { page: item.path }) : t(`ledger.undone.${item.action}`, { page: item.path })} ${t(`ledger.undoneReason.${undoneReasonKey(item.reason)}`, { key: item.key ?? "" })}${item.copy ? ` ${t("ledger.undoneCopy", { copy: item.copy })}` : ""}`).join(" ")}
                          </p>
                        ) : null}
                        {entry.leftAsIs?.length ? (
                          <p data-testid="round-ledger-left-as-is" className="mt-2 text-body leading-body text-[color:var(--color-text-tertiary)]">
                            {entry.leftAsIs.map((page) => t("ledger.leftAsIs", { page })).join(" ")}
                          </p>
                        ) : null}
                        <ChangedPages entry={entry} pageTitle={pageTitle} />
                        <WrittenFiles label={t("ledger.rewritten")} paths={pagesWritten(entry)} nameOf={pageTitle} />
                        <WrittenFiles label={t("ledger.wrote")} paths={sourcesWritten(entry)} nameOf={(path) => path.replace(/^sources\//, "")} />
                        {newest.has(entry.id) && pagesToReview(entry).length > 0 ? (
                          <Link {...WRITE_AGAIN_ADDRESS} data-testid="round-ledger-write-again"
                            className={controlClass({ shape: "link", size: "lg", tone: "accent", className: "mt-3" })}>{t("ledger.writeAgain")}</Link>
                        ) : null}
                        {entry.note === "no-agent" ? (
                          <p className="mt-2 text-label leading-label text-[color:var(--color-amber-source-a90)]">
                            {t("ledger.noAgent")}{" "}
                            {agentsDoor}
                          </p>
                        ) : null}
                        {isOfTheAccount(entry.summary) ? <p className="mt-2 text-label leading-label">{agentsDoor}</p> : null}
                        {entry.note === "stopped" ? (
                          <p className="mt-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{tAutomations("runStopped")}</p>
                        ) : null}
                        {entry.refused.length > 0 ? (
                          <p className="mt-2 truncate text-label leading-label text-[color:var(--color-danger-text)]">
                            {t("ledger.refused")}: {entry.refused.join(", ")}
                          </p>
                        ) : null}
                        {entry.called.length > 0 ? (
                          <p className="mt-1 truncate text-label leading-label text-[color:var(--color-text-quaternary)]" title={entry.called.join(", ")}>
                            {t("ledger.called")}: {entry.called.map((tool) => tool.replace(/^mcp__[^_]+(?:-[^_]+)*__/, "")).join(", ")}
                          </p>
                        ) : null}
                      </article>
                    </>
                  )}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </div>
  );
}
