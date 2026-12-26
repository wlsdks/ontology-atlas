import { useTranslations } from "use-intl";

import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { agentDisplayName } from "@/shared/lib/agent-activity/agent-display-name";
import { cn } from "@/shared/lib/cn";
import type { AgentHere as Session } from "@/shared/lib/git/use-agents-here";
import { controlClass } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { Link } from "@/shared/ui/routing/link";

/** What the person has to know first, first. */
const PRESSING: readonly Session["state"][] = ["waiting", "working", "open"];

/** Stands on the words' baseline, raised so that its middle is the middle of their capitals (0.72 em tall). */
const DOT_PLACE = "relative bottom-[calc(0.36em-3px)] size-1.5 shrink-0 rounded-full";

const DOT: Readonly<Record<Session["state"], string | null>> = {
  waiting: "bg-[color:var(--color-status-warning)]",
  working: "bg-[color:var(--color-status-success)]",
  open: null,
};

/**
 * That a Claude Code session Atlas can see is in this folder, beside the branch: it works, waits for
 * the person, or is open; a press opens Monitor. With none seen nothing stands here, since Atlas
 * cannot know that nobody works in the folder.
 */
export function AgentHere({ sessions }: { sessions: readonly Session[] }) {
  const t = useTranslations("atlasGit.agent");
  const state = PRESSING.find((each) => sessions.some((session) => session.state === each));
  if (!state) return null;
  const dot = DOT[state];
  const count = sessions.length;
  const waiting = sessions.filter((session) => session.state === "waiting").length;
  // The colour of the dot is never the only thing that says one of several waits.
  const several = waiting > 0 ? t("severalWaiting", { count, waiting }) : t("several", { count });
  return (
    <Tooltip side="bottom" content={t("hint")}>
      <Link
        {...DESTINATION_ADDRESS.workStatus}
        data-testid="git-agent-here"
        data-agent-here={state}
        className={controlClass({ shape: "link", size: "lg", tone: "secondary", hoverInk: "strong", className: cn("git-fade-in ml-4 shrink-0 items-baseline gap-2 whitespace-nowrap leading-body", !dot && "@max-fold/page:hidden") })}
      >
        {dot ? <span aria-hidden className={cn(DOT_PLACE, dot)} /> : null}
        <span className="@max-fold/page:sr-only">{count > 1 ? several : t(state, { agent: agentDisplayName("claude-code") ?? "" })}</span>
      </Link>
    </Tooltip>
  );
}
