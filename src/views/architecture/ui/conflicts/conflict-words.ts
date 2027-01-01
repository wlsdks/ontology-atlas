import type { HarnessConflictsRead } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';

import type { BranchRow, ReadAnswer } from './branch-rows';
import { pairsCompared, type ConflictsT } from './conflict-text';

/** The heading and sentence of an answer that holds no map: why nothing was compared. */
export function stateWords(answer: HarnessConflictsRead, t: ConflictsT): { title: string; body: string } | null {
  switch (answer.state) {
    case 'oneWorktree':
      return { title: t('one.title'), body: t('one.body') };
    case 'oldGit':
      return { title: t('oldGit.title'), body: t('oldGit.body', { version: answer.version }) };
    case 'noBase':
      return { title: t('noBase.title'), body: t('noBase.body', { repository: answer.repository }) };
    case 'failed':
      return { title: t('failed.title'), body: t('failed.body', { repository: answer.repository }) };
    case 'read':
      // `branches` counts those with commits of their own, so at zero nothing was compared.
      return answer.branches === 0 ? { title: t('nothing.title'), body: t('nothing.body', { base: answer.base }) } : null;
  }
}

/** What the map shows in a sentence: who has to fix it, who may go on, and what nobody compared. */
export function mapWords(read: ReadAnswer, rows: readonly BranchRow[], t: ConflictsT): { title: string; body: string } {
  const { base, pairs, untried } = read;
  const count = rows.filter(({ standing }) => standing === 'arrives').length;
  const waiting = untried.filter(({ reason }) => reason === 'limit').length;
  const later = waiting > 0 ? [t('untried.limit', { count: waiting })] : [];
  if (pairs.length > 0) {
    const left = untried.length > waiting ? [t('untried.count', { count: untried.length - waiting })] : [];
    return { title: t('title', { count: pairs.length }), body: [t(pairs.every(({ bIsBase }) => bIsBase) ? 'leadBase' : 'lead', { count, base }), ...left, ...later].join(' ') };
  }
  const { total, compared } = pairsCompared(read);
  // No pair got a verdict, so the read says nothing about a conflict and must not sound like it.
  if (compared === 0) return { title: t('notCompared.title'), body: [t('notCompared.body', { total }), ...later].join(' ') };
  if (untried.length > 0) return { title: t('none.soFar'), body: [t('none.bodyPart', { total, compared }), ...later].join(' ') };
  return { title: t('none.title'), body: t('none.body', { count, base }) };
}
