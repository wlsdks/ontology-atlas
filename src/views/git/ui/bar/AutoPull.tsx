import type { ComponentType } from "react";
import { Check, LoaderCircle, TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import type { AutoPullMove, AutoPullNow } from "@/shared/lib/git/auto-pull";
import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";
import { useClockTime } from "@/shared/lib/locale-text/use-clock-time";
import { useDismissibleMenu } from "@/shared/lib/overlays/use-dismissible-menu";
import { useSessionListReadEnabled } from "@/shared/lib/preferences/work-status-preferences";
import { useVisibleClock } from "@/shared/lib/render-timing/use-visible-clock";
import { Button } from "@/shared/ui";
import { menuRow, menuRule, menuSurface } from "@/shared/ui/surfaces/menu-surface";
import { folderNameOf } from "@/widgets/git-repository";

import { autoPullWords, endsByAsking, unreadWords, type AutoPullTone } from "./auto-pull-words";
import { BarPress } from "./BarPress";

const MINUTE_MS = 60_000;
/** A wait that ends within the hour needs no clock. */
const LONG_MS = 60 * MINUTE_MS;
const QUIET = "text-[color:var(--color-text-tertiary)]";
const WARNS = "text-[color:var(--color-status-warning)]";

type Mark = ComponentType<{ size?: number }>;

/** The knob is cut out of the track, so the ground of the press shows through it. */
const SwitchedOn: Mark = () => (
  <svg width={24} height={14} viewBox="0 0 24 14" fill="currentColor">
    <path fillRule="evenodd" d="M7 0h10a7 7 0 0 1 0 14H7A7 7 0 0 1 7 0Zm10 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z" />
  </svg>
);
const SwitchedOff: Mark = () => (
  <svg width={24} height={14} viewBox="0 0 24 14" fill="none" className={QUIET}>
    <rect x={0.667} y={0.667} width={22.667} height={12.667} rx={6.333} stroke="currentColor" strokeWidth={1.333} />
    <circle cx={7} cy={7} r={4} fill="currentColor" />
  </svg>
);
/** Two whole bars: outlined ones read as a book at this size. */
const Waits: Mark = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
    <path d="M5.5 4v8M10.5 4v8" />
  </svg>
);
const Checks: Mark = ({ size }) => <LoaderCircle size={size} className="motion-safe:animate-spin" />;
const Warns: Mark = ({ size }) => <TriangleAlert size={size} className={WARNS} />;

const MARK: Readonly<Record<AutoPullTone, Mark | null>> = { off: null, checks: Checks, done: Check, waits: Waits, "needs-person": Warns };

/** One time a person reads beside a count, and one they read in a sentence. */
function useTimes() {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const nowMs = useVisibleClock(MINUTE_MS);
  const clock = useClockTime(nowMs);
  const short = (at: string) => {
    const atMs = Date.parse(at);
    const daysAgo = calendarDaysBetween(atMs, nowMs);
    return daysAgo === 0 ? clock(atMs) : daysAgo === 1 ? t("history.yesterday") : format.dateTime(atMs, { month: "short", day: "numeric" });
  };
  return { short, whole: (at: string) => clock(Date.parse(at)), isLong: (at: string) => nowMs - Date.parse(at) >= LONG_MS };
}

/** What must end before it can be switched on. */
const CANNOT_START: ReadonlySet<AutoPullNow["state"]["kind"]> = new Set(["no-origin", "no-branch", "not-following", "no-origin-branch"]);

/**
 * That new commits of origin's `main` come into it by themselves: how that stands now, which opens what it waits
 * for and what it brought, and beside it the switch. Both have the form of the bar's other presses: a mark over its words.
 */
export function AutoPull({ now, isUnread, isSetting, onSet, onSee, onAsk, onOpenMove }: {
  now: AutoPullNow;
  /** The newest read had no answer. */
  isUnread: boolean;
  isSetting: boolean;
  onSet: (isOn: boolean) => void;
  /** The panel shows the newest move. */
  onSee: () => void;
  /** Asks origin now, whatever branch is open; what the bar's Fetch asks depends on that branch. */
  onAsk: () => void;
  /** Opens the commit `main` stood on before. */
  onOpenMove: (move: AutoPullMove) => void;
}) {
  const t = useTranslations("atlasGit");
  const times = useTimes();
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const { isOn, branch, place, state, waitsSinceAt, moves } = now;
  const words = isUnread ? unreadWords(t) : autoPullWords(t, now, times);
  const name = branch === null ? t("autoPull.nameAlone") : t("autoPull.name", { branch });
  // Off, an agent at work holds nothing back, so it stands beside the switch before that is pressed.
  const seesAgents = useSessionListReadEnabled();
  const hint = t("autoPull.hint", { branch: branch ?? "main" });
  const canSwitch = isOn || !CANNOT_START.has(state.kind);
  // A folder on `Main` gets no commits, and the reason names it already.
  const goesInto = state.kind === "stopped" && state.because.kind === "other-case" ? null : place;
  const show = () => {
    setOpen(true);
    onSee();
  };
  return (
    <div ref={ref} role="group" aria-label={name} data-testid="git-auto-pull" data-state={state.kind} className="relative ml-3 flex shrink-0 @max-[76rem]/git:ml-1 items-center">
      <BarPress
        data-testid="git-auto-pull-state"
        icon={MARK[words.tone]}
        label={words.value}
        aria-label={`${name}, ${words.value}`}
        hint={words.title}
        isOpen={open}
        aria-expanded={open}
        aria-controls="git-auto-pull-panel"
        onClick={() => (open ? setOpen(false) : show())}
        // With no room for the words the mark alone stands here, level with the other icons. Off says nothing: the switch does.
        narrowLabel={"\u00a0"}
        className={cn("w-42 px-1 @max-[76rem]/git:w-7", words.tone === "off" && "invisible @max-[30rem]/git:hidden", words.tone === "needs-person" && WARNS)}
      />
      <BarPress
        data-testid="git-auto-pull-switch"
        role="switch"
        aria-checked={isOn}
        aria-label={name}
        icon={isOn ? SwitchedOn : SwitchedOff}
        label={name}
        narrowLabel={t("autoPull.nameAlone")}
        hint={!canSwitch ? words.title : seesAgents ? hint : `${hint} ${t("autoPull.agentsUnseen")}`}
        isWaiting={!canSwitch || isSetting}
        isRunning={isSetting}
        // What cannot be switched says why.
        onClick={() => (canSwitch ? onSet(!isOn) : show())}
        className="w-28 @max-[76rem]/git:w-16"
      />
      {open ? (
        <div id="git-auto-pull-panel" data-testid="git-auto-pull-panel" className={cn(menuSurface("app"), "absolute top-full right-0 z-10 mt-3.5 w-[min(420px,calc(100vw-6rem))] p-1.5 text-left whitespace-normal")}>
          <div className="flex items-start gap-3 px-2.5 py-2">
            <div role="status" className="min-w-0 flex-1 text-pretty break-keep">
              <p className={cn("text-body leading-body font-[var(--font-weight-emphasis)] [overflow-wrap:anywhere]", words.tone === "needs-person" ? WARNS : "text-[color:var(--color-text-primary)]")}>{words.title}</p>
              {words.body === null ? null : <p className="mt-0.5 text-body leading-body whitespace-pre-line text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{words.body}</p>}
              {waitsSinceAt === null || isUnread || !times.isLong(waitsSinceAt) ? null : <p data-fact="waits-since" className={cn("mt-2 text-body leading-body", QUIET)}>{t("autoPull.waitsSince", { time: times.whole(waitsSinceAt) })}</p>}
              {goesInto === null || goesInto.kind === "here" ? null : (
                <p data-fact="place" className={cn("mt-2 text-body leading-body [overflow-wrap:anywhere]", QUIET)}>
                  {goesInto.kind === "nowhere" ? t("autoPull.place.nowhere", { branch: branch ?? "" }) : t("autoPull.place.elsewhere", { branch: branch ?? "", folder: folderNameOf(goesInto.folder) })}
                </p>
              )}
            </div>
            {endsByAsking(state) && !isUnread ? (
              <Button size="sm" variant="outline" data-testid="git-auto-pull-ask" onClick={onAsk} className="shrink-0">
                {t("autoPull.ask")}
              </Button>
            ) : null}
          </div>
          {moves.length > 0 ? (
            <>
              <div className={cn(menuRule("app"), "-mx-1.5")} aria-hidden />
              <ul data-testid="git-auto-pull-moves" className="max-h-[min(288px,40vh)] overflow-y-auto [scrollbar-width:thin]">
                {moves.map((move) => (
                  <li key={move.at}>
                    <button
                      type="button"
                      title={t("autoPull.did.hint", { branch: branch ?? "" })}
                      onClick={() => {
                        setOpen(false);
                        onOpenMove(move);
                      }}
                      className={cn(menuRow("app"), "h-12 gap-3")}
                    >
                      <span className={cn("w-13 shrink-0 truncate text-label leading-body tabular-nums", QUIET)}>{times.short(move.at)}</span>
                      <span className="flex min-w-0 flex-1 flex-col text-left leading-body">
                        <span className="truncate text-[color:var(--color-text-primary)]">{t("autoPull.did.row", { branch: branch ?? "", count: move.commits })}</span>
                        {move.title === null ? null : <span className={cn("truncate text-label leading-body", QUIET)}>{move.commits > 1 ? t("autoPull.did.more", { title: move.title, count: move.commits - 1 }) : move.title}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <div className={cn(menuRule("app"), "-mx-1.5")} aria-hidden />
          <p className={cn("px-2.5 py-2 text-label leading-body text-pretty break-keep", QUIET)}>
            {t("autoPull.limits")} {t(seesAgents ? "autoPull.agentsSeen" : "autoPull.agentsUnseen")}
          </p>
        </div>
      ) : null}
    </div>
  );
}
