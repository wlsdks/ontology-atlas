import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { waitAge, type ForYouCutOffRow, type ForYouRow } from '../model/for-you-row';
import { cutOffWhere } from '../model/for-you-row-address';
import { cutOffWords } from './cut-off-text';
import { FactRows, KEYED, KeyMark, QUIET_BUTTON, StageAct, StageCard, StageHead, type Fact } from './stage-parts';

/** A change Atlas has no ending for: what it was about, when, and where to look at what became of it. */
export function CutOffStage({ row, nowMs, onOpen, onDismiss }: { row: ForYouCutOffRow; nowMs: number; onOpen: (row: ForYouRow) => void; onDismiss: (row: ForYouCutOffRow) => void }) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const format = useFormatter();
  const { atMs, on, act } = row.cutOff;
  const { title, look, isOwn } = cutOffWords(t, row.cutOff);
  const { screen, place } = cutOffWhere(row.cutOff);
  const door = place === 'here' ? screen : null;
  const facts: Fact[] = [
    ...(on ? [{ id: 'about', label: t('cutOff.about'), value: on, mono: true }] : []),
    ...(atMs > 0 ? [{ id: 'when', label: t('cutOff.when'), value: format.dateTime(new Date(atMs), { dateStyle: 'medium', timeStyle: 'short' }) }] : []),
    ...(isOwn ? [] : [{ id: 'act', label: t('cutOff.recordedAs'), value: act, mono: true }]),
  ];
  return (
    <StageCard
      head={
        <StageHead kind="cutOff" name="Atlas">
          {atMs > 0 ? <span className="flex-none">{t('ago', { age: waitAge(Math.max(0, nowMs - atMs), locale) })}</span> : null}
        </StageHead>
      }
      ask={title}
      foot={
        <div className="flex flex-col gap-3">
          {door ? (
            <StageAct
              action={
                <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => onOpen(row)}>
                  {t(`action.${door.button}`)}
                  <KeyMark>↵</KeyMark>
                </Button>
              }
            >
              {look}
            </StageAct>
          ) : (
            <p className="break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{look}</p>
          )}
          <StageAct
            action={
              <Button variant={door ? 'outline' : 'primary'} size="sm" className={cn(door && QUIET_BUTTON, KEYED)} data-testid="for-you-dismiss" onClick={() => onDismiss(row)}>
                {t('cutOff.dismiss')}
                <KeyMark>{door ? 'N' : '↵'}</KeyMark>
              </Button>
            }
          >
            {t('cutOff.dismissDoes')}
          </StageAct>
        </div>
      }
    >
      <FactRows facts={facts} />
    </StageCard>
  );
}
