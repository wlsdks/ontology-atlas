import { talkBoxes } from '@/features/talk-box';
import type { TalkView } from '@/shared/contract/task-asks';

import { metLimitOf } from '../../../model/talk/row-standing';
import type { TalkOf } from '../talk/use-agent-talk';
import { LimitSeat } from './LimitSeat';
import { useLimitRest } from './use-limit-rest';

/** The sentence goes past the message box, so what the person has half written there stays. */
const tell = ({ task, terminal }: TalkOf, words: string) => void talkBoxes.post(task, { terminal, id: crypto.randomUUID(), text: words, limit: 'follows' });

/** The limit at the foot of a conversation whose last turn met it; nothing stands here until its account is read. */
export function TalkLimit({ of, talk, account }: { of: TalkOf; talk: TalkView; account: string | null }) {
  const told = useLimitRest(account, metLimitOf(talk));
  if (told === null) return null;
  const before = talk.turns.at(-2)?.ended;
  return (
    <div data-testid="talk-seat" data-is="limit" className="@container -mx-4">
      <LimitSeat {...told} isAgain={before?.kind === 'failed' && before.by === 'rate-limit'} onGoOn={(words) => tell(of, words)} />
    </div>
  );
}
