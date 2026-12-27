import type { ComponentProps, Dispatch, SetStateAction } from 'react';

import { Button } from '@/shared/ui/controls/button';
import { Surface } from '@/shared/ui';

import { TalkPermissionCard } from '../../TalkPermissionCard';
import type { ChatT, SessionState } from '../chat-panel-props';
import { ChoiceCard } from '../talk/ChoiceCard';
import type { usePermissionReview } from './use-permission-review';

type CardProps = ComponentProps<typeof TalkPermissionCard>;
type PermissionReview = ReturnType<typeof usePermissionReview>;

interface PermissionSlotProps {
  t: ChatT;
  vaultRoot: string | null;
  pending: SessionState['pending'];
  review: Pick<
    PermissionReview,
    'pendingHeld' | 'pendingForCard' | 'pendingHeldChangeSet' | 'permissionDeferred' | 'answerHold' | 'livePendingRef' | 'requestCorrection'
  >;
  setDeferredPermission: Dispatch<SetStateAction<SessionState['pending']>>;
  taskReview: CardProps['taskReview'];
  previewRequestKey: string | null;
  activePreviewIndex: number;
  onActiveItemChange: (requestKey: string, itemIndex: number) => void;
}

export function PermissionSlot({
  t,
  vaultRoot,
  pending,
  review,
  setDeferredPermission,
  taskReview,
  previewRequestKey,
  activePreviewIndex,
  onActiveItemChange,
}: PermissionSlotProps) {
  const { pendingHeld, pendingForCard, pendingHeldChangeSet, permissionDeferred, answerHold, livePendingRef, requestCorrection } = review;
  return (
    <Surface
      open={Boolean(pending) || answerHold > 0}
      origin="bottom center"
      motion="overlay"
      // It gives way before the composer does: the turn's Stop is there.
      className="flex max-h-[70%] min-h-0 shrink flex-col [@media(max-height:800px)]:max-h-[50%]"
    >
      {permissionDeferred ? (
        <div className="ai-row-swap flex items-center gap-3 rounded-panel border border-[color:var(--color-divider)] p-[var(--card-pad)]" data-testid="talk-permission-deferred">
          <p className="min-w-0 flex-1 text-label leading-label text-[color:var(--color-text-secondary)]">{t('permission.deferredNotice')}</p>
          <Button variant="outline" size="sm" onClick={() => setDeferredPermission(null)}>
            {t('permission.resumeReview')}
          </Button>
        </div>
      ) : pendingHeld?.request.onlyPerson === 'choice' ? (
        <ChoiceCard key={String(pendingHeld.request.requestId)} t={t} pending={pendingForCard ?? pendingHeld} />
      ) : pendingHeld ? (
        <TalkPermissionCard
          key={`${pendingHeld.request.toolCallId ?? ''}:${String(pendingHeld.request.requestId)}:${pendingHeld.lostAnswers ?? 0}`}
          vaultPath={vaultRoot}
          pending={pendingForCard ?? pendingHeld}
          taskReview={taskReview}
          onRequestCorrection={pendingHeld.request.reviewKind === 'ontology-write' ? requestCorrection : undefined}
          onDefer={pendingHeld.request.reviewKind === 'ontology-write' ? () => {
            if (livePendingRef.current === pendingHeld) setDeferredPermission(pendingHeld);
          } : undefined}
          changeSet={pendingHeldChangeSet}
          activeItemIndex={
            (pendingHeld.request.toolCallId ?? pendingHeld.request.toolName) === previewRequestKey
              ? activePreviewIndex
              : 0
          }
          onActiveItemChange={(itemIndex) => {
            const requestKey =
              pendingHeld.request.toolCallId ?? pendingHeld.request.toolName ?? 'ontology-write';
            onActiveItemChange(requestKey, itemIndex);
          }}
        />
      ) : null}
    </Surface>
  );
}
