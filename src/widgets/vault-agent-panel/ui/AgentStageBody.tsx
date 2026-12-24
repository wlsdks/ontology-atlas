import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { ChangedThisConversation, UndoUnavailableNotice } from '@/features/agent-undo';
import type { FirstWordsChip } from '@/features/vault-agent';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { SENT_LOG_RELATIVE_PATH } from '@/shared/lib/llm-connection/sent-log';
import { Button } from '@/shared/ui';
import { FolderBusyState } from '@/shared/ui/agent-dock/folder-busy-state';

import { approvalOutcome } from '../model/approval-outcome';
import type { ConceptName } from '../model/concept-names';
import type { AgentPanelStage } from '../model/panel-stage';
import type { useVaultAgent } from '../model/use-vault-agent';
import { AgentChooseConnection } from './AgentChooseConnection';
import { AgentEmptyStage } from './AgentEmptyStage';
import { AgentScopeSheet } from './AgentScopeSheet';
import { AgentToolApprovalCard } from './AgentToolApprovalCard';
import { AgentTranscript, type TurnDestination } from './AgentTranscript';
import { BuildFromCode, type BuildOffer } from './BuildFromCode';

/**
 * What fills the dock under the identity block in each stage: no folder, nothing connected, the
 * consent sheet before anything is sent, or the conversation.
 */
export function AgentStageBody({
  open,
  stage,
  agent,
  vaultPath,
  destination,
  names,
  headerSubject,
  firstWordsChips,
  build,
  onFocusNode,
  onHoverSlug,
  onPrefill,
  onOpenModels,
  onDecide,
  answererSelect,
  onAcceptScope,
  onOpenFolder,
  onClose,
}: {
  open: boolean;
  stage: AgentPanelStage;
  agent: ReturnType<typeof useVaultAgent>;
  vaultPath: string | null;
  destination: TurnDestination;
  names: ReadonlyMap<string, ConceptName>;
  headerSubject: string | null;
  firstWordsChips: readonly FirstWordsChip[];
  build: BuildOffer | null;
  onFocusNode: (slug: string) => void;
  onHoverSlug?: (slug: string | null) => void;
  onPrefill: (text: string) => void;
  onOpenModels: () => void;
  /** Apply or Cancel was pressed: the card's buttons are about to go. */
  onDecide: () => void;
  /** The picker of who answers, offered on the consent sheet too. */
  answererSelect: ReactNode;
  onAcceptScope: () => void;
  onOpenFolder?: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('vaultAgentPanel');
  const tGrayArea = useTranslations('grayArea');
  const failureLookup = useFailureLookup();
  switch (stage.kind) {
    case 'no-folder':
      return (
        <div data-testid="vault-agent-notice" className="flex flex-col items-start gap-2">
          <p className="break-keep text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('degraded.noVaultTitle')}</p>
          <p className="break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{t('degraded.noVaultBody')}</p>
          <Button data-testid="vault-agent-open-folder" onClick={onOpenFolder}>
            {t('degraded.noVaultAction')}
          </Button>
        </div>
      );
    case 'no-key':
      return <AgentChooseConnection open={open} chips={firstWordsChips} onPrefill={onPrefill} />;
    case 'scope':
      return (
        <>
          {/* The consent card stands at the floor where Send will stand, so the next control reads as "this opened". */}
          <div aria-hidden="true" className="min-h-0 shrink grow" />
          <AgentScopeSheet
            provider={stage.provider === 'local' ? t('provider.local') : destination.name}
            host={destination.host}
            auditPath={SENT_LOG_RELATIVE_PATH}
            labels={{
              title: t('scope.title'),
              body: ({ provider: name, host }) => t('scope.body', { provider: name, host }),
              liveRows: t('scope.liveRows'),
              consent: t('scope.consent'),
              recorded: (path) => t('scope.recorded', { path }),
              accept: t('scope.accept'),
              cancel: t('scope.cancel'),
            }}
            answererSelect={answererSelect}
            onAccept={onAcceptScope}
            onCancel={onClose}
          />
        </>
      );
    case 'chat': {
      const writesWait = agent.approval?.status === 'pending' || agent.approval?.status === 'applying';
      const buildAgain = build?.unfinished && build.code === 'connected' && !agent.running && !writesWait && !agent.folderBusy ? build : null;
      return (
        <>
          {agent.turns.length === 0 && agent.folderBusy ? null : agent.turns.length === 0 ? (
            <AgentEmptyStage chips={firstWordsChips} build={build} onPrefill={onPrefill} />
          ) : (
            <>
            <AgentTranscript
              turns={agent.turns}
              names={names}
              headerSubject={headerSubject}
              destination={destination}
              onFocusNode={onFocusNode}
              onHoverSlug={onHoverSlug}
              onPrefill={onPrefill}
              onOpenModels={onOpenModels}
            />
            {buildAgain ? <BuildFromCode build={buildAgain} /> : null}
            </>
          )}
          {agent.folderBusy ? <FolderBusyState says={t(agent.folderBusy.waiting ? 'folderWaiting' : 'folderBusy')} onStop={agent.folderBusy.stop} /> : null}
          {agent.approval ? (
            <AgentToolApprovalCard
              approval={agent.approval}
              outcome={approvalOutcome(agent.approval.failures, {
                lookup: failureLookup, callFailed: t('approval.callFailed'), sourceAccessRequired: tGrayArea('sourceAccessRequired'),
              })}
              onApply={() => {
                onDecide();
                void agent.apply();
              }}
              onCancel={() => {
                onDecide();
                agent.cancelApproval();
              }}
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
                cancelled: {
                  person: t('approval.cancelled'),
                  answerer: t('approval.wentAnswerer'),
                  permission: t('approval.wentPermission'),
                  stopped: t('approval.wentStopped'),
                },
                failed: (count) => t('approval.failed', { count }),
                unconfirmed: (count) => t('approval.unconfirmed', { count }),
                rowNotWritten: t('approval.rowNotWritten'),
                rowUnconfirmed: t('approval.rowUnconfirmed'),
              }}
            />
          ) : null}
          {agent.undoUnavailable ? (
            <p data-testid="agent-undo-unavailable" className="break-keep text-label tracking-label text-[color:var(--color-text-tertiary)]">
              <UndoUnavailableNotice reason={agent.undoUnavailable} applied />
            </p>
          ) : null}
          <ChangedThisConversation
            rootPath={vaultPath}
            conversationId={agent.conversationId}
            turnRunning={agent.running || agent.approval?.status === 'applying'}
          />
        </>
      );
    }
  }
}
