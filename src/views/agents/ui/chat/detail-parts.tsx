import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useAgentDoctor } from '@/features/acp-doctor';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { TextPress } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';

export interface ChatAgentDetailProps {
  entry: ChatAgentEntry;
  /** Whether the MCP tab has a page for this agent. */
  hasMcp: boolean;
  /** What stands over the name: the way back to the screen that led here. */
  above?: ReactNode;
  onOpenChat: (runtimeId: string) => void;
  onOpenMcp: () => void;
  onRuntimesChanged: () => void;
  /** Holds this agent open while the list reorders around it, as it does when Remove ends. */
  onKeepSelected: () => void;
}

/** The connection check of one agent. A sign-in can lapse, or be made in a terminal, after the list was read. */
export function useCheckOf({ runtime, lane }: ChatAgentEntry) {
  return useAgentDoctor(runtime.id, announceAcpRuntimesChanged, {
    asText: true,
    // The chat's own row then has the one press that signs in.
    signsInAbove: lane.reason === 'signIn',
    onChecked: (checks) => {
      const login = checks.find((check) => check.id === 'login')?.state;
      const listAgrees = !(login === 'problem' && runtime.state === 'ready') && !(login === 'ok' && runtime.state === 'login-needed');
      if (!listAgrees) announceAcpRuntimesChanged();
    },
  });
}

/** What the check found, then what Reconnect ends while it is one of the presses above. */
export function CheckAnswer({ doctor }: { doctor: ReturnType<typeof useCheckOf> }) {
  return (
    <div className="grid min-w-0 gap-2">
      {doctor.result}
      {doctor.resetNote ? <p data-testid="agent-doctor-reset-note" className="max-w-[var(--measure-prose)] break-keep text-pretty pb-2 text-label leading-prose text-[color:var(--color-text-tertiary)]">{doctor.resetNote}</p> : null}
    </div>
  );
}

export function OpenChatPress({ entry, disabled = false, onOpenChat }: { entry: ChatAgentEntry; disabled?: boolean; onOpenChat: (runtimeId: string) => void }) {
  const t = useTranslations('agents.board.chatAction');
  return (
    <TextPress lead disabled={disabled} aria-label={t('chatName', { agent: entry.label })} data-testid={`app-settings-runtime-chat-${entry.id}`} data-primary-action onClick={() => onOpenChat(entry.id)}>
      {t('chat')}
    </TextPress>
  );
}
