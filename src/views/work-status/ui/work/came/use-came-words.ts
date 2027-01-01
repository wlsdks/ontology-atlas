import { useTranslations } from 'use-intl';

import { useAge, useRoundAge } from '@/widgets/work-monitor';
import { useCheckWords } from './use-check-words';
import type { CameHead, EndedHead, RowSays, RowSection } from './what-came';

/** How it ended and when, for the block's head. */
export function useHeadWords(head: CameHead, nowMs: number): string {
  const t = useTranslations('workStatus.startWork.came.head');
  const age = useRoundAge(head.atMs ?? nowMs, nowMs);
  return head.is === 'not-heard' ? t('not-heard') : t(head.is, { age });
}

/** That the agent worked on behind its report and how that ended; `null` leaves the ending out. */
export function useWentOnWords(later: EndedHead | null, nowMs: number): string {
  const t = useTranslations('workStatus.startWork.came');
  const age = useRoundAge(later?.atMs ?? nowMs, nowMs);
  if (later === null) return t('line.went-on');
  return later.is === 'not-heard' ? t('wentOn.not-heard') : t(`wentOn.${later.is}`, { age });
}

const AT_IN_WORDS = { 'failed-at': 'failed', 'stopped-at': 'stopped' } as const;

/** What a task's row and the folded panel say of its end; `null` where they say nothing of it. */
export function useRowWords(says: RowSays | null, nowMs: number): string | null {
  const t = useTranslations('workStatus.startWork.came.row');
  const head = useTranslations('workStatus.startWork.came.head');
  const finished = useTranslations('workStatus.row');
  const ofChecks = useCheckWords();
  const age = useAge(says && 'atMs' in says ? says.atMs : nowMs, nowMs).words;
  if (says === null) return null;
  switch (says.is) {
    case 'report': return reportWords(t, says);
    case 'checks': return says.report === null ? ofChecks.row(says.checks) : t('both', { first: ofChecks.row(says.checks), second: reportWords(t, says.report) });
    case 'finished-at': return finished('finished', { age });
    case 'failed-at':
    case 'stopped-at': return head(AT_IN_WORDS[says.is], { age });
    default: return t(says.is);
  }
}

function reportWords(t: ReturnType<typeof useTranslations<'workStatus.startWork.came.row'>>, { leftOut, notChecked }: Extract<RowSays, { is: 'report' }>): string {
  if (leftOut.is === 'none' && notChecked.is === 'none') return t('nothing-missing');
  if (leftOut.is === 'not-said' && notChecked.is === 'not-said') return t('neither-said');
  if (leftOut.is === 'told' && notChecked.is === 'told' && (leftOut.count === null || notChecked.count === null)) return t('some-of-both');
  const part = (section: RowSection, name: 'left-out' | 'not-checked') => {
    if (section.is === 'none') return [];
    if (section.is === 'not-said') return [t(`${name}-not-said`)];
    return [section.count === null ? t(`some-${name}`) : t(name, { count: section.count })];
  };
  const [first, second] = [part(leftOut, 'left-out'), part(notChecked, 'not-checked')];
  // What was said comes before what was not: a narrow row cuts its end.
  const parts = leftOut.is === 'not-said' ? [...second, ...first] : [...first, ...second];
  return parts.length === 2 ? t('both', { first: parts[0]!, second: parts[1]! }) : parts[0]!;
}
