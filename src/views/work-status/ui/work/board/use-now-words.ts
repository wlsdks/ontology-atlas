import { useTranslations } from 'use-intl';

import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { useAgeWords } from '@/widgets/work-monitor';

import type { BoardLine, Now } from '../../../model/board/board-lines';
import type { RowGlyph } from '../StateGlyph';

export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** What a line is at, in the few words of its row. */
export function useNowWords(): (now: Now, nowMs: number) => string {
  const t = useTranslations('workStatus.board.now');
  const words = useAgeWords();
  return (now, nowMs) => {
    // Whole minutes alone: twenty rows that count seconds would never stand still.
    const age = (sinceMs: number) => words(stepAgeOf(sinceMs, nowMs, 'quiet').text);
    switch (now.is) {
      case 'waits':
        return now.sinceMs === null ? t('waits') : t('waitsFor', { age: age(now.sinceMs) });
      case 'failed':
        return now.sinceMs === null ? t('failed') : t('failedAgo', { age: age(now.sinceMs) });
      case 'still':
        return t('stillFor', { age: age(now.sinceMs) });
      case 'quiet':
        return now.sinceMs === null ? t('quiet') : t('stillFor', { age: age(now.sinceMs) });
      case 'does':
        return t(`does.${now.does}`);
      case 'waitsForSubagents':
        return t('waitsForSubagents', { count: now.count });
      case 'subagentOf':
        return t('subagentOf', { name: now.name });
      case 'left':
        if (now.commits > 0 && now.files > 0) return t('leftBoth', { commits: now.commits, files: now.files });
        if (now.commits > 0 && now.isPushed !== null) return t(now.isPushed ? 'leftPushed' : 'leftUnpushed', { count: now.commits });
        return now.commits > 0 ? t('leftCommits', { count: now.commits }) : t('leftFiles', { count: now.files });
      case 'meets':
        return t('meets', { file: basename(now.path) });
      case 'changed':
        return t('changed', { count: now.files });
      default:
        return t(now.is);
    }
  };
}

/** Amber waits for the person, red meets another, white is worth a look; what works is grey, and what rests fainter. */
export function nowInkOf({ now: { is }, group }: BoardLine): string {
  if (is === 'waits') return 'text-[color:var(--color-status-warning)]';
  if (is === 'meets' || is === 'failed') return 'text-[color:var(--workshop-act-text)]';
  if (is === 'still' || is === 'quiet' || is === 'unheard') return 'text-[color:var(--color-text-primary)]';
  return group === 'works' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]';
}

/** No green here: that work is done says nothing of whether it is right. */
export function boardGlyphOf({ group, now }: BoardLine): RowGlyph {
  if (group === 'asks') return 'waits';
  if (group === 'failed') return 'stopped';
  if (group === 'works') return now.is === 'still' || now.is === 'quiet' ? 'silent' : now.is === 'unheard' ? 'waits' : 'works';
  if (group === 'merged') return 'done';
  return now.is === 'missing' ? 'stopped' : group === 'unchanged' ? 'idle' : 'left';
}
