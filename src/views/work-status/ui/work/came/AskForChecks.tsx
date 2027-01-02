import { useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';
import { useAnswerGuard } from '@/widgets/work-monitor';

import { createAskedSteps } from '../../../model/work/asked-steps';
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

/** Lives as long as the app, so that one turn is answered once however often its card is drawn. */
const askedChecks = createAskedSteps<CheckAsk['do']>(Date.now);

/** Has the agent repair or run what Atlas saw fail or missed, without a word typed. */
export function AskForChecks({ task, turn, onContinue, ask }: AskForChecksProps) {
  const t = useTranslations('workStatus.startWork.came.checks');
  const sending = useTranslations('workStatus.left')('sending');
  const words = useCheckWords();
  const troubleWords = useTroubleWords(task.program);
  const asked = useSyncExternalStore(askedChecks.subscribe, askedChecks.read)[task.id];
  const { ref, press } = useAnswerGuard(`${turn} ${ask.do}`);
  const now = asked?.left === turn ? asked : null;
  if (now?.is === 'sent') return null;
  const send = () => askedChecks.ask(task.id, ask.do, turn, () => sendToAgent(task, t(`askWords.${ask.do}`, { names: ask.do === 'test' ? '' : words.names(ask.rows) }), onContinue));
  return (
    <div ref={ref} className="px-1.5 pb-1.5">
      {now?.why ? <p role="alert" data-testid="work-checks-failed" className="pb-2 pl-8.5 pr-2.5 text-body leading-body break-keep text-[color:var(--color-status-warning)]">{troubleWords(now.why)}</p> : null}
      <Button variant="fill" size="sm" className={WIDE} busy={now?.is === 'sending'} busyLabel={sending} data-testid="work-checks-ask" {...press(() => void send())}>{t(`ask.${ask.do}`)}</Button>
    </div>
  );
}
