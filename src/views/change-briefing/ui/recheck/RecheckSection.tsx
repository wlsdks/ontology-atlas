import { useId } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { HistoryCutNote, type MapEvidenceAvailability } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { MAP_CHECK_REASONS, type RecheckGroup } from '../../model/recheck';
import { staleParts } from '../../model/recheck-triage';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { isWholeReading, type RecheckReading } from '../../model/use-recheck';
import type { ReviewQueue } from '../../model/use-review-queue';
import { FOOT_BELOW, NOTICE_ROOM } from '../notice-room';
import { CheckGroupList } from './CheckGroupList';
import { MapCheckFindings } from './MapCheckFindings';
import { PressReceipts } from './PressReceipts';
import { QuestionView } from './QuestionView';

/** Why no comparison was made, for the states that have a next step; `app-only` has no Git. */
const UNMEASURED: Partial<Record<MapEvidenceAvailability, 'unmeasured' | 'unmeasuredNoGit'>> = { 'no-paths': 'unmeasured', unreadable: 'unmeasuredNoGit' };
const OPEN_MAP = controlClass({ shape: 'chip', size: 'md', hoverSurface: 'lift', hoverInk: 'strong', className: 'flex-none border-[color:var(--color-border-soft)]' });
const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

type CheckGroup = RecheckGroup & { reason: 'names-gone' | 'area-behind' };
const isCheckGroup = (group: RecheckGroup): group is CheckGroup => MAP_CHECK_REASONS.has(group.reason);

/** Review's first tab: one description at a time, asked about beside the code it was written from, then what the nightly check found. */
export function RecheckSection({ reading, board, queue, onOpenFolder, onSeeMerged }: {
  reading: RecheckReading;
  board: RecheckBoard;
  queue: ReviewQueue;
  /** Null for the example, which has no folder to change. */
  onOpenFolder: (() => void) | null;
  onSeeMerged: () => void;
}) {
  const t = useTranslations('changeBriefing.recheck');
  const codeFolder = useTranslations('codeFolder');
  const locale = useLocale();
  const headingId = useId();
  const { recheck, availability, mapCheck, searched, unreached, untold } = reading;
  const { triage, settled } = board;
  const busy = reading.reading || board.readingCauses;
  const unmeasured = unreached.length > 0 ? undefined : UNMEASURED[availability];
  const remaining = triage.total;
  const allSettled = !busy && remaining === 0 && settled > 0;
  const nothingIsDue = !busy && remaining === 0 && settled === 0 && !unmeasured && isWholeReading(reading) && mapCheck?.found.state !== 'failed' && mapCheck?.found.state !== 'newer';
  const { gone, moved } = staleParts(triage);
  const onlyGone = remaining > 0 && gone === remaining;
  const isConnected = searched.some((source) => source.connected);
  /* More files missing than found says the map stands beside the wrong code before it says each file is gone. */
  const doubtsFolder = !busy && !isConnected && onOpenFolder !== null && gone > moved + reading.intact;
  const lookedIn = onlyGone ? t(searched.length > 1 ? 'lookedInSeveral' : isConnected ? 'lookedInConnected' : 'lookedIn', { folder: new Intl.ListFormat(locale).format(searched.map((source) => folderName(source.root))) }) : null;
  const checkGroups = recheck.groups.filter(isCheckGroup);
  if (reading.unread || board.ungrouped || (remaining > 0 && !queue.isReady)) return <section aria-labelledby={headingId} aria-busy data-testid="recheck-section" className="pt-6">
    <h2 id={headingId} className="sr-only">{t('title')}</h2>
    <p role="status" data-testid="recheck-unread" className="text-body text-[color:var(--color-text-tertiary)]">{t('listReading')}</p>
  </section>;
  const findings = mapCheck ? <MapCheckFindings mapCheck={mapCheck}>{checkGroups.map((group) => <CheckGroupList key={group.reason} group={group} />)}</MapCheckFindings> : null;
  return <section aria-labelledby={headingId} aria-busy={busy} data-testid="recheck-section" data-recheck-total={busy ? undefined : remaining} className={cn('flex flex-1 flex-col gap-6 pt-6', NOTICE_ROOM, FOOT_BELOW)}>
    {allSettled ? <h2 id={headingId} className="text-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [word-break:keep-all]">{isWholeReading(reading) ? t('allSettled') : t('progress', { done: settled })}</h2>
      : <h2 id={headingId} className="sr-only">{t('title')}</h2>}
    {onlyGone ? <p className="text-body text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{t('ledeGone', { count: remaining })}. {lookedIn}</p> : null}
    {doubtsFolder ? <div data-testid="recheck-right-folder" className="flex items-center justify-between gap-6 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-[var(--card-pad)]">
      <p className="min-w-0 text-body text-[color:var(--color-text-primary)] [word-break:keep-all]">{t('rightFolder')}</p>
      <Button variant="outline" size="md" className="flex-none" onClick={onOpenFolder}>{t('openOther')}</Button>
    </div> : null}
    {allSettled ? <div className="max-w-sm"><PressReceipts board={board} onUndone={queue.choose} /></div> : null}
    {allSettled ? <Button variant="outline" size="md" data-testid="recheck-see-merged" className="self-start" onClick={onSeeMerged}>{t('seeMerged')}</Button> : null}
    {nothingIsDue ? <p data-testid="recheck-empty" className="text-body text-[color:var(--color-text-secondary)]">{t('empty')}</p> : null}
    {board.causesUnread && remaining > 0 ? <p role="status" data-testid="recheck-causes-unread" className="text-body text-[color:var(--color-danger-text)]">{t('causesUnread')}</p> : null}
    {unreached.length > 0 ? <div data-testid="recheck-code-unreached" className="flex items-center gap-6">
      <p className="min-w-0 max-w-[72ch] text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">
        {unreached[0]!.root === '' ? t('codeUnreadRecord') : t('codeUnreached', { folder: new Intl.ListFormat(locale).format(unreached.map((source) => folderName(source.root))) })}
      </p>
      <Button variant="outline" size="md" className="flex-none" onClick={onSeeMerged}>{codeFolder('connect')}</Button>
    </div> : null}
    <HistoryCutNote untold={untold} className="max-w-[72ch] text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]" />
    {unmeasured ? <div data-testid="recheck-unmeasured" className="flex items-center gap-6">
      <p className="min-w-0 max-w-[72ch] text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{t(unmeasured)}</p>
      {unmeasured === 'unmeasured' ? <Link to="/$locale/topology/" className={OPEN_MAP}>{t('openMap')}</Link>
        : onOpenFolder ? <Button variant="outline" size="md" className="flex-none" onClick={onOpenFolder}>{t('openOther')}</Button> : null}
    </div> : null}
    {queue.question ? <QuestionView queue={queue} board={board}>{findings}</QuestionView> : findings}
  </section>;
}
