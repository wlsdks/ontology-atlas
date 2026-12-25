import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { authRepairOf } from '@/features/acp-session';
import { SETS_UP_IN_APP } from '@/features/agent-setup';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { Button, CompactCopyButton } from '@/shared/ui';
import { TextPress, textPressClass } from '@/shared/ui/controls/text-press';

import { nextStepOf } from '../../model/chat-agents';
import { ExternalLink } from '../agent-actions';
import { AgentDetails } from './AgentDetails';
import { CheckAnswer, OpenChatPress, useCheckOf, type ChatAgentDetailProps } from './detail-parts';
import { OwnSignInDetail } from './OwnSignInDetail';
import { AgentSheet, AskingRow, RowNote, SheetRow, SheetSection } from './page-parts';

/**
 * One agent, everything the app can do for it: its chat beside the map with the one press that moves it
 * forward, then the facts and presses of every other day behind Details.
 */
export function ChatAgentDetail(props: ChatAgentDetailProps) {
  return props.entry.chats && SETS_UP_IN_APP.has(props.entry.id) ? <OwnSignInDetail {...props} /> : <OwnGuideDetail {...props} />;
}

/** An agent that installs and signs in by its own guide or a terminal, and one no chat opens for. */
function OwnGuideDetail({ entry, hasMcp, above, onOpenChat, onOpenMcp }: ChatAgentDetailProps) {
  const t = useTranslations('agents');
  const tCodex = useTranslations('agentSetup.codex');
  const { runtime, lane } = entry;
  const doctor = useCheckOf(entry);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const repair = authRepairOf(runtime.id);
  const isCodex = repair.tool === 'codex';
  const terminalCommand = lane.reason === 'signIn' ? repair.command : null;
  const next = nextStepOf(lane, terminalCommand !== null);
  const guide = lane.action === 'installGuide' || lane.action === 'signInGuide' ? lane.action : null;
  const check = () => {
    // What the check finds is drawn there.
    setDetailsOpen(true);
    void doctor.scan();
  };
  return (
    <AgentSheet name={entry.label} above={above} note={isCodex && (lane.reason === 'signIn' || lane.reason === 'install') ? tCodex('account') : null} data-testid={`app-settings-runtime-${runtime.id}`} data-runtime-row-state={runtime.state}>
      <SheetSection title={t('accounts.chatRow')} under={entry.chats && isCodex ? t('chat.terminalSignIn') : null} data-testid="agents-chat-state" data-chat-reason={lane.reason}>
        {next === 'noChat' ? (
          <>
            <SheetRow
              press={hasMcp ? <TextPress lead data-testid={`agents-chat-to-mcp-${entry.client?.id}`} onClick={onOpenMcp}>{t('chat.toMcp')}</TextPress> : null}
            >
              <span className="text-[color:var(--color-text-primary)]">{t('chat.next.noChat.title')}</span>
            </SheetRow>
            <RowNote>{t('chat.next.noChat.body')}</RowNote>
            {hasMcp ? null : <RowNote>{t('chat.mcpNone')}</RowNote>}
          </>
        ) : lane.reason === 'checking' || lane.reason === 'detecting' ? (
          <AskingRow>{t(`board.chat.${lane.reason}`)}</AskingRow>
        ) : (
          <>
            <SheetRow
              press={
                lane.action === 'chat' ? (
                  <OpenChatPress entry={entry} onOpenChat={onOpenChat} />
                ) : lane.action === 'check' ? (
                  <Button size="xs" className="-my-1" data-primary-action disabled={doctor.scanning} data-testid={`app-settings-runtime-check-${runtime.id}`} onClick={check}>
                    {t(doctor.scanning ? 'board.server.checking' : 'board.chatAction.check')}
                  </Button>
                ) : guide && runtime.website ? (
                  <ExternalLink href={runtime.website} testId="app-settings-runtime-install" className={textPressClass({ lead: true })}>
                    {t(`board.chatAction.${guide}`)}
                  </ExternalLink>
                ) : null
              }
            >
              {lane.reason === 'ready' ? t('chat.signedIn') : t(`board.chat.${lane.reason}`)}
            </SheetRow>
            {next ? <RowNote>{t(`chat.next.${next}.body`, { agent: entry.label })}</RowNote> : null}
            {terminalCommand ? <CommandLine command={terminalCommand} /> : null}
          </>
        )}
      </SheetSection>
      <AgentDetails
        entry={entry}
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        website={guide ? null : runtime.website}
        check={entry.chats ? doctor.scanButton : null}
        result={<CheckAnswer doctor={doctor} />}
      />
    </AgentSheet>
  );
}

function CommandLine({ command }: { command: string }) {
  const t = useTranslations('agents.chat');
  const { state, copy } = useCopyFeedback();
  return (
    <div
      data-testid="agents-chat-command"
      className="mt-1 mb-2 flex min-w-0 max-w-[36rem] items-center gap-2 rounded-chip border border-[color:var(--color-border-soft)] py-1 pr-1 pl-3"
    >
      <span className="sr-only">{t('command')}</span>
      <code className="min-w-0 flex-1 truncate font-mono text-body leading-body text-[color:var(--color-text-primary)]">
        <span aria-hidden className="text-[color:var(--color-text-tertiary)]">$ </span>
        {command}
      </code>
      <CompactCopyButton state={state} copied={state === 'copied'} label={t('copyCommand')} ariaLabel={t('copyCommandName', { command })} onClick={() => void copy(command)} />
    </div>
  );
}
