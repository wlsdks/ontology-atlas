import { useTranslations } from "use-intl";
import { MessageSquare } from "lucide-react";

import type { AcpTurnActivity } from "@/features/acp-session";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { HeaderDoor } from "@/shared/ui";

/**
 * The door to the conversation docked beside a screen, in its title bar. It stays where it is while
 * the dock is open, selected, and a second press puts the dock away. Behind a shut dock a running
 * turn shows as a dot in the icon's place, with the phase in the tooltip and the accessible name:
 * the face keeps one width, so the controls beside it never move.
 */
export function ConversationDoor({
  doing,
  agentLabel,
  open,
  onToggle,
  testId,
}: {
  /** What the running turn is doing, or `null` between turns. */
  doing: AcpTurnActivity["state"] | null;
  /** The runtime that is answering — named in the accessible name, not on the chip face. */
  agentLabel: string;
  /** The dock is showing the conversation. */
  open: boolean;
  onToggle: () => void;
  testId: string;
}) {
  const t = useTranslations("acpChat");
  const tActivity = useTranslations("agentActivity");
  // An open dock shows the turn itself, so the door names only the destination.
  const phase = doing && !open ? tActivity(`phase.${doing}`) : null;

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
