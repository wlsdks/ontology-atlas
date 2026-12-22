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
  return (
    <Tooltip side="bottom" content={t("hint")}>
      <Link
        {...DESTINATION_ADDRESS.workStatus}
        data-testid="git-agent-here"
        data-agent-here={state}
        className={controlClass({ shape: "link", size: "lg", tone: "secondary", hoverInk: "strong", className: "git-fade-in ml-4 shrink-0 items-baseline gap-2 whitespace-nowrap leading-body" })}
      >
        {dot ? <span aria-hidden className={cn("size-1.5 shrink-0 self-center rounded-full", dot)} /> : null}
        {sessions.length > 1 ? t("several", { count: sessions.length }) : t(state, { agent: agentDisplayName("claude-code") ?? "" })}
      </Link>
    </Tooltip>
  );
}
