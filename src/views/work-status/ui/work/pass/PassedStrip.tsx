import { useId, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import type { TalkView } from '@/shared/contract/task-asks';
import type { TaskTalk } from '@/shared/lib/agent-chat/talk/task-talk';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { Button } from '@/shared/ui';

import { senders } from './passing';

const NOTHING_TO_HEAR = () => () => {};

/** What the person's Enter does there now. */
type EnterDoes = 'sends' | 'answers' | 'nothing';

function enterIn(talk: TalkView, hasEnded: boolean): EnterDoes {
  if (hasEnded || talk.stands === 'ended') return 'nothing';
  return talk.stands === 'asks' || talk.stands === 'asks-elsewhere' || talk.asks.length > 0 || talk.asksFirst !== null ? 'answers' : 'sends';
}
const SAYS = { sends: 'unsent', answers: 'behindAsk', nothing: 'wentUnsent' } as const;

/** Under the terminal whose input line holds what another task's agent said, until the person enters or clears it. */
export function PassedStrip({ talk, hasEnded, onOpenTask }: { talk: TaskTalk | null; hasEnded: boolean; onOpenTask: (task: string) => void }) {
  const t = useTranslations('workStatus.pass');
  const textId = useId();
  const view = useSyncExternalStore(talk?.subscribe ?? NOTHING_TO_HEAR, () => talk?.read().talk ?? null);
  const sending = view?.sending;
  const passed = sending?.state.kind === 'not-entered' && sending.state.why === 'left-to-the-person' ? sending : null;
  const sender = useSyncExternalStore(senders.subscribe, () => (passed ? senders.of(passed.id) : null));
  const [shownOf, setShownOf] = useState<string | null>(null);
  const { state: copied, copy } = useCopyFeedback();
  if (view === null || passed === null) return null;
  const enter = enterIn(view, hasEnded);
  const isTextShown = shownOf === passed.id;
  return (
    <div data-testid="work-passed" data-enter={enter} className="flex-none border-t border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-1)] py-3 pl-6 pr-4">
      <div className="flex min-h-10 flex-wrap items-center gap-x-6 gap-y-2">
        <svg aria-hidden width="132" height="14" viewBox="0 0 132 14" fill="none" className="flex-none stroke-[color:var(--color-text-secondary)] max-[70rem]:hidden">
          <circle cx="5" cy="7" r="4" className="fill-[color:var(--color-text-secondary)]" />
          <path d="M9 7h110" strokeWidth="2" />
          <circle cx="125" cy="7" r="5.5" strokeWidth="2" className="stroke-[color:var(--color-text-primary)]" />
        </svg>
        <div role="status" className="min-w-60 flex-1 break-keep text-body leading-body">
          <p className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] wrap-anywhere">{sender ? t('from', { task: sender.name }) : t('fromAnother')}</p>
          <p className="text-[color:var(--color-text-secondary)]">{t(SAYS[enter])}</p>
        </div>
        <span className="flex flex-none items-center gap-2">
          <Button size="xs" variant="ghost" data-testid="work-passed-show" aria-expanded={isTextShown} aria-controls={textId} onClick={() => setShownOf(isTextShown ? null : passed.id)}>{t(isTextShown ? 'hideText' : 'showText')}</Button>
          {enter === 'nothing' ? <Button size="xs" variant="outline" data-testid="work-passed-copy" onClick={() => void copy(passed.text)}>{t(copied === 'copied' ? 'copied' : copied === 'failed' ? 'copyFailed' : 'copy')}</Button> : null}
          {sender ? <Button size="xs" variant="outline" data-testid="work-passed-sender" onClick={() => onOpenTask(sender.task)}>{t('openSender')}</Button> : null}
        </span>
      </div>
      <p id={textId} hidden={!isTextShown} data-testid="work-passed-text" className="atlas-scroll-quiet mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap text-body leading-body text-[color:var(--color-text-secondary)] wrap-anywhere">{isTextShown ? passed.text : null}</p>
    </div>
  );
}
