import { useTranslations } from "use-intl";

import { agentDisplayName } from "@/shared/lib/agent-activity/agent-display-name";
import { cn } from "@/shared/lib/cn";
import type { AgentHere as Session } from "@/shared/lib/git/use-agents-here";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { AgentMark } from "@/widgets/git-repository";

import { BAR_BOX, BAR_REST } from "./BarPress";

/** What the person has to know first, first. */
const HOLDING = ["waiting", "working"] as const;

/**
 * That a Claude Code session in this folder works or waits for the person, which is why Switch, New branch,
 * Stash and Pop wait too; a press opens it in Work, the one that waits first. One that is merely open holds
 * nothing back, so nothing stands here for it.
 */
export function AgentHere({ sessions: seen, onOpenWork }: { sessions: readonly Session[]; onOpenWork: (worktreeId: string) => void }) {
  const t = useTranslations("atlasGit.agent");
  const sessions = HOLDING.flatMap((each) => seen.filter((session) => session.state === each));
  const state = HOLDING.find((each) => sessions.some((session) => session.state === each));
  const [first] = sessions;
  if (!state || !first) return null;
  const count = sessions.length;
  const waiting = sessions.filter((session) => session.state === "waiting").length;
  // The colour of the mark is never the only thing that says one of several waits.
  const several = waiting > 0 ? t("severalWaiting", { count, waiting }) : t("several", { count });
  const whole = count > 1 ? several : t(state, { agent: agentDisplayName("claude-code") ?? "" });
  return (
    <>
    <span aria-hidden data-bar-divider="" className="mx-2 h-6 w-px bg-[color:var(--color-divider)] @max-[88rem]/git:hidden" />
    <Tooltip side="bottom" content={<><p>{whole}</p><p>{t("holds")}</p><p className="text-[color:var(--color-text-tertiary)]">{t("hint")}</p></>} panelClassName="pointer-events-none max-w-[min(20rem,calc(100vw-2rem))] px-3 py-2">
      <button type="button" onClick={() => onOpenWork(first.worktreeId)} data-testid="git-agent-here" data-agent-here={state} aria-label={whole} className={cn(BAR_BOX, BAR_REST, "git-fade-in px-3 @max-[88rem]/git:px-2 @min-[88rem]/git:flex-row @min-[88rem]/git:gap-2.5")}>
        <span aria-hidden className="relative flex h-4.5 items-center tabular-nums">
          {/* The sidebar moves for the same work, and one branch moves in one place. */}
          <AgentMark state={state} isStill />
          {count > 1 ? <span className="absolute left-full pl-1 font-[var(--font-weight-strong)] @min-[88rem]/git:hidden">{count}</span> : null}
        </span>
        <span aria-hidden className="flex flex-col items-start @max-[88rem]/git:hidden">
          <span className={cn("font-[var(--font-weight-emphasis)]", state === "waiting" ? "text-[color:var(--color-status-warning)]" : "text-[color:var(--color-text-primary)]")}>{whole}</span>
          <span>{t(`next.${state}`)}</span>
        </span>
        <span aria-hidden data-press-label="" className="@min-[88rem]/git:hidden @max-[60rem]/git:hidden">{t(`row.${state}`)}</span>
      </button>
    </Tooltip>
    </>
  );
}
