import { useTranslations } from "use-intl";

import { agentDisplayName } from "@/shared/lib/agent-activity/agent-display-name";
import { cn } from "@/shared/lib/cn";
import type { AgentHere as Session } from "@/shared/lib/git/use-agents-here";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { AgentMark } from "@/widgets/git-repository";

import { BAR_BOX, BAR_REST } from "./BarPress";

/** What the person has to know first, first. */
const PRESSING: readonly Session["state"][] = ["waiting", "working", "open"];

/**
 * That a Claude Code session Atlas can see is in this folder, beside the branch: it works, waits for
 * the person, or is open; a press opens it in Work, the one that waits first. With none seen nothing
 * stands here, since Atlas cannot know that nobody works in the folder.
 */
export function AgentHere({ sessions, onOpenWork }: { sessions: readonly Session[]; onOpenWork: (worktreeId: string) => void }) {
  const t = useTranslations("atlasGit.agent");
  const state = PRESSING.find((each) => sessions.some((session) => session.state === each));
  const [first] = sessions;
  if (!state || !first) return null;
  const count = sessions.length;
  const waiting = sessions.filter((session) => session.state === "waiting").length;
  // The colour of the mark is never the only thing that says one of several waits.
  const several = waiting > 0 ? t("severalWaiting", { count, waiting }) : t("several", { count });
  const whole = count > 1 ? several : t(state, { agent: agentDisplayName("claude-code") ?? "" });
  return (
    <Tooltip side="bottom" content={<><p>{whole}</p><p className="text-[color:var(--color-text-tertiary)]">{t("hint")}</p></>} panelClassName="pointer-events-none max-w-[min(20rem,calc(100vw-2rem))] px-3 py-2">
      <button type="button" onClick={() => onOpenWork(first.worktreeId)} data-testid="git-agent-here" data-agent-here={state} aria-label={whole} className={cn(BAR_BOX, BAR_REST, "git-fade-in ml-1 px-2", state === "open" && "@max-fold/page:hidden")}>
        <span aria-hidden className="relative flex h-4.5 items-center tabular-nums">
          {/* The sidebar moves for the same work, and one branch moves in one place. */}
          <AgentMark state={state} isStill />
          {count > 1 ? <span className="absolute left-full pl-1 font-[var(--font-weight-strong)]">{count}</span> : null}
        </span>
        <span aria-hidden data-press-label="" className="@max-[88rem]/git:hidden">{whole}</span>
        <span aria-hidden data-press-label="" className="hidden @max-[88rem]/git:inline @max-[60rem]/git:hidden">{t(`row.${state}`)}</span>
      </button>
    </Tooltip>
  );
}
