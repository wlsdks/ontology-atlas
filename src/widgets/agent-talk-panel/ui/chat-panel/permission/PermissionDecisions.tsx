import { useTranslations } from 'use-intl';

import type { PendingPermission } from '@/features/agent-talk';
import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { FeedbackGlyph } from '@/shared/motion/status-glyphs/FeedbackGlyph';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { meaningAuthority as readMeaningAuthority } from './allow-once-gate';
import { PermissionOffer } from './PermissionOffer';
import type { usePermissionAnswer } from './use-permission-answer';

type PermissionOption = PendingPermission['request']['options'][number];

/**
 * Where a person answers: Reject and Allow once side by side, the rare task answers (correct, defer)
 * above them, and what the program itself offers beside a plain yes.
 */
export function PermissionDecisions({
  taskBound,
  meaningAuthority,
  onRequestCorrection,
  onDefer,
  answer,
  answeredText,
  legendId,
  allowDisabled,
  allowOnce,
  rejectOnce,
  offer,
  words,
  resolve,
}: {
  taskBound: boolean;
  meaningAuthority: ReturnType<typeof readMeaningAuthority>;
  onRequestCorrection?: () => void;
  onDefer?: () => void;
  answer: ReturnType<typeof usePermissionAnswer>;
  answeredText: string;
  legendId: string;
  allowDisabled: boolean;
  allowOnce: PermissionOption | undefined;
  rejectOnce: PermissionOption | undefined;
  /** What the agent itself offers beside yes and no. */
  offer?: PendingPermission['offer'];
  /** What the two answers are called where the question is no permission. */
  words?: { allow: string; reject: string };
  resolve: PendingPermission['resolve'];
}) {
  const t = useTranslations('agentTalk.permission');
  const { answered, outcome, failed, settled, receiptReady, answerWith, showReceipt } = answer;
  const receipt = (
    <p
      key="answered"
      data-testid="talk-permission-answered"
      data-answer={answered ?? undefined}
      data-feedback={outcome ?? 'idle'}
      className="ai-row-swap flex min-h-10 items-center gap-2 text-body leading-body text-[color:var(--color-text-secondary)]"
    >
      <FeedbackGlyph state={outcome ?? 'idle'} icon={null} size={ICON_SIZE.md} />
      <span className="min-w-0">{answeredText}</span>
    </p>
  );
  return (
    <div
      data-testid="talk-permission-decisions"
      className={cn('grid shrink-0 gap-2', (taskBound || offer) && 'border-t border-[color:var(--color-divider)] pt-3')}
    >
      {taskBound && meaningAuthority !== 'unknown' ? (
        <p data-testid="task-review-authority-meaning" className="flex items-center justify-between gap-2 text-label leading-label">
          <span className="text-[color:var(--color-text-tertiary)]">{t('taskReview.authority.meaning')}</span>
          <span className="text-[color:var(--color-text-secondary)]">{t(`taskReview.authority.${meaningAuthority}`)}</span>
        </p>
      ) : null}
      {taskBound && (onRequestCorrection || onDefer) ? (
        <div
          data-testid="task-review-rare-answers"
          aria-hidden={settled ? true : undefined}
          className={cn('flex flex-wrap gap-2', settled && 'map-overlay-out')}
        >
          {onRequestCorrection ? (
            <Button
              variant="outline"
              size="sm"
              data-testid="task-review-correct"
              aria-describedby={`${legendId}-correct`}
              onClick={firstPress(() => answerWith('correct', onRequestCorrection))}
            >
              {t('taskReview.correct')}
            </Button>
          ) : null}
          {onDefer ? (
            <Button
              variant="outline"
              size="sm"
              data-testid="task-review-defer"
              aria-describedby={`${legendId}-defer`}
              onClick={firstPress(onDefer)}
            >
              {t('taskReview.defer')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {failed ? receipt : null}
      <div className="grid">
        <div
          aria-hidden={settled ? true : undefined}
          onAnimationEnd={(event) => {
            if (settled && event.target === event.currentTarget) showReceipt();
          }}
          className={cn('col-start-1 row-start-1 grid grid-cols-2 gap-2', settled && 'map-overlay-out')}
        >
          <Button
            variant="outline"
            className="w-full"
            data-testid="talk-permission-reject"
            onClick={firstPress(() => answerWith('reject', () => resolve(rejectOnce?.optionId ?? null)))}
          >
            {words?.reject ?? t('reject')}
          </Button>
          <Button
            variant="primary"
            className="w-full"
            data-testid="talk-permission-allow"
            aria-describedby={taskBound ? `${legendId}-allow` : undefined}
            disabled={allowDisabled}
            onClick={firstPress(() => answerWith('allow', () => resolve(allowOnce?.optionId ?? null)))}
          >
            {words?.allow ?? t('allowOnce')}
          </Button>
        </div>
        {receiptReady ? <div className="col-start-1 row-start-1">{receipt}</div> : null}
      </div>
      {offer ? <PermissionOffer offer={offer} onTake={() => answerWith('always', offer.take)} /> : null}
    </div>
  );
}
