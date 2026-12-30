import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';
import { useCommitAge } from '@/widgets/work-monitor';

import type { BoardLine } from '../../../model/board/board-lines';
import { COMMAND_CLASS } from '../elsewhere/DoingNow';
import { MeetsGlyph } from './MeetsGlyph';

const MOST_PATHS = 3;

interface MeetingCardProps {
  meets: BoardLine['meets'];
  nowMs: number;
  onCompare: (key: string) => void;
  onGoTo: (key: string) => void;
}

/** Which other agent changed the same files, when each did, what both made of them, and the way to it. */
export function MeetingCard({ meets, nowMs, onCompare, onGoTo }: MeetingCardProps) {
  const t = useTranslations('workStatus.board.meeting');
  const ago = useTranslations('workStatus.age');
  const age = useCommitAge();
  const agoOf = (atMs: number) => ago('ago', { age: age(Math.max(0, nowMs - atMs)) });
  return meets.map(({ key, name, files }) => (
    <section key={key} data-testid="board-meeting" className="grid gap-3 rounded-panel bg-[color:var(--color-frame)] p-4">
      <h4 className="flex items-center gap-2.5 text-title leading-title font-[var(--font-weight-emphasis)]"><MeetsGlyph /><span className="min-w-0 truncate">{t('says', { name })}</span></h4>
      <ul className={COMMAND_CLASS}>
        {files.slice(0, MOST_PATHS).map(({ path }) => <li key={path} title={path} className="truncate font-terminal text-terminal leading-body-lg text-[color:var(--color-text-primary)] [direction:rtl] text-left"><bdi>{path}</bdi></li>)}
        {files.length > MOST_PATHS ? <li className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('more', { count: files.length - MOST_PATHS })}</li> : null}
      </ul>
      <p className="text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{t('when', { mine: agoOf(files[0]!.mineAtMs), theirs: agoOf(files[0]!.theirsAtMs), name })}</p>
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button size="sm" variant="fill" data-testid="board-meeting-compare" data-compares={key} onClick={() => onCompare(key)}>{t('compare')}</Button>
        <Button size="sm" variant="ghost" data-testid="board-meeting-go" onClick={() => onGoTo(key)}><span className="max-w-72 truncate">{t('goTo', { name })}</span></Button>
      </div>
    </section>
  ));
}
