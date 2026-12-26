import type { AcpTurnActivity } from "@/features/acp-session";
import type { DrawnFixConversation } from "@/features/workarounds-fix";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { AcpChatPanel } from "@/widgets/acp-chat-panel";
import { useCallback, type ComponentProps } from "react";

type PanelProps = ComponentProps<typeof AcpChatPanel>;

/** A workarounds fix's conversation, in its worktree, briefed by Atlas; its result reaches the lens wherever it is drawn. */
export function FixConversationPanel({ fix, runtime, mcpServers, sessionEnabled, putAway, onTurnActivityChange }: {
  fix: DrawnFixConversation;
  runtime: { id: string; label: string };
  mcpServers: PanelProps["mcpServers"];
  sessionEnabled: boolean;
  putAway?: boolean;
  /** Told with the name of the conversation, since a fix and its check run beside each other. */
  onTurnActivityChange: (conversation: string, activity: AcpTurnActivity | null) => void;
}) {
  const { conversation } = fix;
  const tellTurn = useCallback((activity: AcpTurnActivity | null) => onTurnActivityChange(conversation.key, activity), [onTurnActivityChange, conversation.key]);
  return (
    <AcpChatPanel
      keepKey={conversation.key}
      runtimeId={runtime.id}
      runtimeLabel={runtime.label}
      vaultRoot={conversation.cwd}
      fixId={conversation.fixId}
      askDoor={DESTINATION_ADDRESS.map}
      mcpServers={mcpServers}
      sessionEnabled={sessionEnabled}
      putAway={putAway}
      isInAppTalk
      // The fixing conversation picks up where it was when a sentence goes back to it; every check
      // is a fresh one.
      resumeLatest={conversation.stage === "fixing"}
      openingRequest={conversation.request}
      requestScopeKey={conversation.key}
      onOpeningRequestSent={fix.onRequestSent}
      onTurnStarted={fix.onTurnStarted}
      onTurnEnded={fix.onTurnEnded}
      onTurnStopChange={fix.onTurnStopChange}
      onTurnActivityChange={tellTurn}
    />
  );
}
