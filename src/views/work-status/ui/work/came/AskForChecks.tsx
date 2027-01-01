import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';
import { useAnswerGuard } from '@/widgets/work-monitor';

import type { NotAsked } from '../../../model/work/asked-steps';
import { sendToAgent, useTroubleWords } from '../left/send-to-agent';
import { WIDE } from '../left/StepFrames';
import type { CheckAsk } from './checks-seen';
import { useCheckWords } from './use-check-words';

export interface AskForChecksProps {
  task: StartedTask;
  /** The turn whose end is on show. Once asked, the button waits for the next one. */
  turn: string;
  /** Goes on with the ended conversation, with these words. `null` where nothing was opened. */
  onContinue: (words: string) => Promise<string | null>;
  ask: CheckAsk;
}

/** Has the agent repair or run what Atlas saw fail or missed, without a word typed. */
export function AskForChecks({ task, turn, onContinue, ask }: AskForChecksProps) {
  const t = useTranslations('workStatus.startWork.came.checks');
  const sending = useTranslations('workStatus.left')('sending');
  const words = useCheckWords();
  const troubleWords = useTroubleWords();
  const [asked, setAsked] = useState<{ turn: string; is: 'sending' | 'sent' | 'failed'; why: NotAsked | null } | null>(null);
  const { ref, press } = useAnswerGuard(`${turn} ${ask.do}`);
  const now = asked?.turn === turn ? asked : null;
  if (now?.is === 'sent') return null;
  const send = async () => {
    setAsked({ turn, is: 'sending', why: null });
    const why = await sendToAgent(task, t(`askWords.${ask.do}`, { names: ask.do === 'test' ? '' : words.names(ask.rows) }), onContinue);
    setAsked({ turn, is: why === null ? 'sent' : 'failed', why });
  };
  return (
    <div ref={ref} className="px-1.5 pb-1.5">
      {now?.why ? <p role="alert" data-testid="work-checks-failed" className="pb-2 pl-8.5 pr-2.5 text-body leading-body break-keep text-[color:var(--color-status-warning)]">{troubleWords(now.why)}</p> : null}
      <Button variant="fill" size="sm" className={WIDE} busy={now?.is === 'sending'} busyLabel={sending} data-testid="work-checks-ask" {...press(() => void send())}>{t(`ask.${ask.do}`)}</Button>
    </div>
  );
}
