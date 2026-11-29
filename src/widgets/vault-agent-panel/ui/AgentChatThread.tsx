import { useTranslations } from 'use-intl';

import { ChangedThisConversation, UndoUnavailableNotice } from '@/features/agent-undo';
import type { FirstWordsChip } from '@/features/vault-agent';
import { josa } from '@/shared/lib/locale-text/ko-josa';
import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';

import type { useVaultAgent } from '../model/use-vault-agent';
import { AgentFirstWords } from './AgentFirstWords';
import { AgentToolApprovalCard } from './AgentToolApprovalCard';
import { AgentTranscript } from './AgentTranscript';

/**
 * The conversation itself: turns, the writes waiting for the person, and the first-words chips while
 * it is empty.
 * It grows from the bottom.
 */
export function AgentChatThread({
  agent,
  provider,
  vaultPath,
  firstWordsChips,
  onFocusNode,
  onPrefill,
}: {
  agent: ReturnType<typeof useVaultAgent>;
  provider: ConnectionProvider;
  vaultPath: string | null;
  firstWordsChips: readonly FirstWordsChip[];
  onFocusNode: (slug: string) => void;
  onPrefill: (text: string) => void;
}) {
  const t = useTranslations('vaultAgentPanel');
  return (
    <>
      {/* The conversation grows from the bottom. A spacer, not `justify-end`, which on overflow eats the
          scroll container's top (the first turn disappears above the scroll). */}
      <div aria-hidden="true" className="min-h-0 shrink grow" />
      <AgentTranscript
        turns={agent.turns}
        providerLabel={t(`provider.${provider}`)}
        elapsedSeconds={agent.elapsedSeconds}
        onFocusNode={onFocusNode}
        onPrefill={onPrefill}
        labels={{
          nextStepTitle: t('nextStep.title'),
          retryTitle: t('retry.title'),
          regroundTitle: ({ round, cap }) => t('reground.title', { round, cap }),
          you: t('you'),
          lookingAt: (title) => t('screenContext.lookingAt', { title, josa: josa(title, 'object') }),
          wholeMap: t('screenContext.wholeMap'),
          unsupported: t('unsupported'),
          uncited: t('uncited'),
          charsLabel: (chars) => t('charsLabel', { chars }),
          thinking: t('thinking'),
          thinkingSeconds: (seconds) => t('thinkingSeconds', { seconds }),
          footer: ({ provider: name, rounds }) => t('footer', { provider: name, rounds }),
          footerDetail: ({ chars }) => t('footerDetail', { chars }),
        }}
        renderProposal={() => null}
      />
      {agent.approval ? (
        <AgentToolApprovalCard
          approval={agent.approval}
          onApply={() => void agent.apply()}
          onCancel={agent.cancelApproval}
          labels={{
            title: (count) => t('approval.title', { count }),
            reason: {
              'ask-every-write': t('approval.reasonAskEveryWrite'),
              'undo-not-ready': t('approval.reasonUndoNotReady'),
              policy: t('approval.reasonPolicy'),
            },
            shownPreview: t('approval.shownPreview'),
            shownArguments: t('approval.shownArguments'),
            apply: (count) => t('approval.apply', { count }),
            applying: t('approval.applying'),
            cancel: t('approval.cancel'),
            applied: t('approval.applied'),
            cancelled: t('approval.cancelled'),
            failed: (count) => t('approval.failed', { count }),
          }}
        />
      ) : null}
      {agent.undoUnavailable ? (
        <p data-testid="agent-undo-unavailable" className="mb-2 text-label tracking-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">
          <UndoUnavailableNotice reason={agent.undoUnavailable} applied />
        </p>
      ) : null}
      <ChangedThisConversation
        rootPath={vaultPath}
        conversationId={agent.conversationId}
        turnRunning={agent.running || agent.approval?.status === 'applying'}
      />
      {/* An empty conversation seats three sentences from this folder's real state, computed locally, so
          they arrive in the same frame as the skeleton. */}
      {agent.turns.length === 0 ? (
        <AgentFirstWords
          chips={firstWordsChips}
          title={t('firstWords.title')}
          hint={t('firstWords.hint')}
          onPrefill={onPrefill}
        />
      ) : null}
    </>
  );
}
