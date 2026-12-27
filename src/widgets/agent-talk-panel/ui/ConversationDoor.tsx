import { useTranslations } from "use-intl";
import { MessageSquare } from "lucide-react";

import type { TalkTurnActivity } from "@/features/agent-talk";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useMoruHere } from "@/shared/lib/agent-chat/moru-here";
import { HeaderDoor } from "@/shared/ui";

import { useShownPageDoor } from "../model/app-talk/page-dock";

/**
 * The door to the conversation docked beside a screen, in its title bar. It stays where it is while
 * the dock is open, selected, and a second press puts the dock away. Behind a shut dock a running
 * turn shows as a dot in the icon's place, with the phase in the tooltip and the accessible name:
 * the face keeps one width, so the controls beside it never move. Where Moru stands he is this door, and
 * it draws nothing.
 */
export function ConversationDoor({
  doing,
  agentLabel,
  open,
  onToggle,
  testId,
  isDrawn = true,
}: {
  /** What the running turn is doing, or `null` between turns. */
  doing: TalkTurnActivity["state"] | null;
  /** The runtime that is answering — named in the accessible name, not on the chip face. */
  agentLabel: string;
  /** The dock is showing the conversation. */
  open: boolean;
  onToggle: () => void;
  testId: string;
  /** False where the page has no place for it: then it is a door only while Moru stands for it. */
  isDrawn?: boolean;
}) {
  const t = useTranslations("agentTalk");
  const tActivity = useTranslations("agentActivity");
  // An open dock shows the turn itself, so the door names only the destination.
  const phase = doing && !open ? tActivity(`phase.${doing}`) : null;

  useShownPageDoor({ isOpen: open, toggle: onToggle });
  const isMoruHere = useMoruHere();
  if (isMoruHere || !isDrawn) return null;

  return (
    <HeaderDoor
      onClick={onToggle}
      data-testid={testId}
      data-agent-running={phase ? "true" : undefined}
      aria-expanded={open}
      aria-label={phase ? t("conversationDoor.runningLabel", { agent: agentLabel, phase }) : undefined}
      title={phase ? `${t("conversationDoor.open")} · ${phase}` : t("ariaLabel", { runtime: agentLabel })}
      className="shrink-0"
      icon={
        phase ? (
          <span aria-hidden className="flex size-3 flex-none items-center justify-center">
            <span
              data-testid="conversation-running-dot"
              className="size-1.5 rounded-full bg-[color:var(--color-indigo-accent)] motion-safe:animate-pulse"
            />
          </span>
        ) : (
          <MessageSquare aria-hidden size={ICON_SIZE.sm} className="flex-none" />
        )
      }
    >
      {t("conversationDoor.open")}
    </HeaderDoor>
  );
}
