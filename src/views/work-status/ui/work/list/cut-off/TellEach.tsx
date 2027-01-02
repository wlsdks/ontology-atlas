import { useTranslations } from 'use-intl';

import { useNoticeWords } from '@/features/talk-box';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { useAnswerGuard } from '@/widgets/work-monitor';

import type { Untold } from '../../../../model/work/cut-off/tell-each';
import { FOCUS_CLASS } from '../../work-classes';

interface Presses {
  nameOf: (task: string) => string;
  onOpen: (task: string) => void;
  onTell: (task: string) => void;
}

function UntoldRow({ one: { task, is, notice }, isFirst, nameOf, onOpen, onTell }: { one: Untold; isFirst: boolean } & Presses) {
  const t = useTranslations('workStatus.startWork.cutOff');
  const noticeWords = useNoticeWords();
  // The row under the one that left takes its place, and must not take the second half of a double press.
  const { ref, press } = useAnswerGuard(task);
  const name = nameOf(task);
  const isOwn = is === 'ownWords';
  return (
    <li data-testid="work-untold" data-is={is} className="grid gap-1">
      <div className="flex items-center gap-2">
        <button type="button" title={name} onClick={() => onOpen(task)} className={cn('block min-h-7 min-w-0 flex-1 truncate rounded-card px-2 text-left text-body leading-body text-[color:var(--color-text-primary)] transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>{name}</button>
        <div ref={ref} className="flex-none">
          <Button size="sm" variant="fill" data-testid="work-untold-press" data-leads={isFirst || undefined} aria-label={t(isOwn ? 'openOne' : 'tellOne', { name })} busy={is === 'sending'} busyLabel={isOwn ? undefined : t('telling')} {...press(() => (isOwn ? onOpen(task) : onTell(task)))}>{t(isOwn ? 'open' : 'tell')}</Button>
        </div>
      </div>
      {isOwn ? <p className="px-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('ownWords')}</p> : null}
      {notice ? <p role="alert" className="break-words px-2 text-label leading-label text-[color:var(--color-text-secondary)]">{noticeWords(notice)}</p> : null}
    </li>
  );
}

/** Those open again that were at work: the very words, and a press for each, as none is told with another. */
export function TellEach({ id, untold, onTellNone, ...presses }: { id: string; untold: readonly Untold[]; onTellNone: () => void } & Presses) {
  const t = useTranslations('workStatus.startWork.cutOff');
  return (
    <>
      <div className="grid gap-1.5">
        <h2 id={id} className="text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('untold', { count: untold.length })}</h2>
        <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('tellEach')}</p>
        <p data-testid="work-untold-says" className="break-words rounded-card bg-[color:var(--color-canvas)] px-2 py-2 text-body leading-body text-[color:var(--color-text-secondary)]">{t('says')}</p>
      </div>
      <ul aria-labelledby={id} className="-mx-2 grid max-h-64 gap-1 overflow-y-auto overscroll-contain px-2">
        {untold.map((one, index) => <UntoldRow key={one.task} one={one} isFirst={index === 0} {...presses} />)}
      </ul>
      <Button size="sm" variant="ghost" data-testid="work-untold-leave" className="w-full text-[color:var(--color-text-secondary)]" onClick={onTellNone}>{t('tellNone', { count: untold.length })}</Button>
    </>
  );
}
