import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import type { MapEvidenceAvailability } from '@/features/vault-ontology';
import { textPressClass, TextPress } from '@/shared/ui/controls/text-press';
import { Link } from '@/shared/ui/routing/link';
import type { RecheckMapCheck } from '../../model/use-recheck';
import { mapCheckAddress } from './map-check-address';

/** What the list cannot hold yet, under it: whether the code could be compared, and the last nightly check. The whole sentence is the line's title. */
export function ReviewFoot({ availability, mapCheck, onOpenFolder }: {
  /** Only where nothing could be compared. */
  availability: Extract<MapEvidenceAvailability, 'no-paths' | 'unreadable'> | null;
  mapCheck: RecheckMapCheck | null;
  onOpenFolder: (() => void) | null;
}) {
  const t = useTranslations('changeBriefing.recheck');
  const foot = useTranslations('changeBriefing.review.foot');
  if (availability === null && mapCheck === null) return null;
  return <div data-testid="review-foot" className="flex-none space-y-0.5 pt-3 pr-3 pb-4 pl-3">
    {availability === 'no-paths' ? <Line testId="recheck-unmeasured" name={foot('code')} says={foot('codeNone')} sentence={t('unmeasured')}>
      <Link to="/$locale/topology/" className={textPressClass()}>{t('openMap')}</Link>
    </Line> : null}
    {availability === 'unreadable' ? <Line testId="recheck-unmeasured" name={foot('code')} says={foot('codeNoGit')} sentence={t('unmeasuredNoGit')}>
      {onOpenFolder ? <TextPress onClick={onOpenFolder}>{t('openOther')}</TextPress> : null}
    </Line> : null}
    {mapCheck ? <CheckLine mapCheck={mapCheck} /> : null}
  </div>;
}

const CHECK_WORDS = { none: ['checkNone', 'checkNone'], reading: ['checkReading', 'checkReading'], failed: ['checkFailed', 'checkFailed'], newer: ['checkNewer', 'checkNewer'] } as const;

function CheckLine({ mapCheck: { found, scheduleId } }: { mapCheck: RecheckMapCheck }) {
  const t = useTranslations('changeBriefing.recheck');
  const foot = useTranslations('changeBriefing.review.foot');
  const locale = useLocale();
  const isUnscheduled = found.state === 'none' && scheduleId === null;
  const day = found.state === 'ready' ? new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(found.checkedAt)) : null;
  const [says, sentence] = found.state === 'ready' ? [day!, t('checkFrom', { date: day! })] : [foot(CHECK_WORDS[found.state][0]), t(CHECK_WORDS[found.state][1])];
  return <Line testId="recheck-map-check" state={found.state} name={foot('check')} says={says} sentence={sentence}>
    {found.state === 'reading' || found.state === 'newer' ? null : <Link {...mapCheckAddress(found, scheduleId)} data-testid="recheck-map-check-next" aria-label={isUnscheduled ? t('scheduleCheck') : undefined} className={textPressClass()}>
      {isUnscheduled ? foot('schedule') : t('openAutomations')}
    </Link>}
  </Line>;
}

function Line({ testId, state, name, says, sentence, children }: { testId: string; state?: string; name: string; says: string; sentence: string; children?: ReactNode }) {
  return <div data-testid={testId} data-state={state} className="flex min-h-8 items-center gap-3 text-body">
    <p title={sentence} className="flex min-w-0 flex-1 flex-wrap gap-x-3">
      <span className="flex-none text-[color:var(--color-text-secondary)]">{name}</span>
      <span aria-hidden className="truncate text-[color:var(--color-text-tertiary)]">{says}</span>
      <span className="sr-only">{sentence}</span>
    </p>
    {children}
  </div>;
}
