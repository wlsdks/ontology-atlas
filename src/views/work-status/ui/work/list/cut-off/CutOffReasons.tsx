import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { NotOpened } from '../../../../model/work/cut-off/offer';
import { usePlaceWords } from '../../use-place-words';
import { useRefusalWords } from '../../use-refusal-words';
import { FOCUS_CLASS } from '../../work-classes';

/** Why a task did not go on, and what helps where that is short. */
function useReasonWords(): (task: StartedTask, why: NotOpened['why']) => { why: string; then?: string } {
  const t = useTranslations('workStatus.startWork.cutOff.why');
  const ofAccount = useTranslations('workStatus.taskAccount');
  const placeWords = usePlaceWords();
  const refusalWords = useRefusalWords();
  return (task, why) => {
    switch (why.is) {
      case 'place': return { why: placeWords(task, why.place).short };
      case 'elsewhere': return { why: t('elsewhere') };
      case 'accountGone': return { why: t('account') };
      case 'noConversation': return { why: ofAccount('noConversation') };
      case 'signIn': return { why: t('signIn') };
      case 'limit': return { why: t('limit', { count: why.most }), then: t('limitThen') };
      case 'refused': return { why: refusalWords(why.why) };
    }
  };
}

export interface CutOffReasonsProps {
  left: readonly NotOpened[];
  label: string;
  taskOf: (id: string) => StartedTask | undefined;
  nameOf: (id: string) => string;
  onOpen: (id: string) => void;
}

/** Each reason over the tasks it holds for. A press on a task opens it, where the person can put it right. */
export function CutOffReasons({ left, label, taskOf, nameOf, onOpen }: CutOffReasonsProps) {
  const wordsOf = useReasonWords();
  const reasons = new Map<string, { then?: string; tasks: string[] }>();
  for (const { task: id, why } of left) {
    const task = taskOf(id);
    if (!task) continue;
    const words = wordsOf(task, why);
    const same = reasons.get(words.why);
    if (same) same.tasks.push(id);
    else reasons.set(words.why, { then: words.then, tasks: [id] });
  }
  return (
    <ul aria-label={label} data-testid="work-cut-off-reasons" className="grid max-h-64 gap-2 overflow-y-auto overscroll-contain rounded-card bg-[color:var(--color-canvas)] py-2">
      {[...reasons].map(([why, { then, tasks }]) => (
        <li key={why}>
          <p className="break-words px-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{why}{then ? <><br />{then}</> : null}</p>
          <ul>
            {tasks.map((id) => (
              <li key={id}>
                <button type="button" title={nameOf(id)} onClick={() => onOpen(id)} className={cn('block min-h-7 w-full truncate rounded-card px-2 text-left text-body leading-body text-[color:var(--color-text-primary)] transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>{nameOf(id)}</button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
