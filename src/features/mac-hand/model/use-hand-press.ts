import { useTranslations } from 'use-intl';
import { useRef, useState } from 'react';

import { offerAndPress, type Became, type Pressed } from '@/shared/lib/atlas-client/act';
import type { Acts, Failed } from '@/shared/lib/atlas-client/call';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';

import type {} from '../contract';

type HandAct = Extract<keyof Acts, `hand_${string}`>;
/** An act of the hand under way, as `offerAndPress` answers it. */
type HandPressed<Name extends HandAct> = Promise<Pressed<Name> | { kind: 'failed'; failure: Failed<string> }>;

/** Every act of the hand has one target, so its press has one ending. */
async function endingOf<Name extends HandAct>(pressed: HandPressed<Name>): Promise<Became<Name> | { kind: 'not-done'; failure: Failed<string> } | { kind: 'unknown' }> {
  const ended = await pressed;
  if (ended.kind === 'failed') return { kind: 'not-done', failure: ended.failure };
  return (ended.kind === 'ok' ? ended.value[0] : undefined) ?? { kind: 'unknown' };
}

/** Lets no further act of the conversation start; it settles once the desk has answered, whatever it said. */
export const stopHand = async (conversation: string): Promise<void> => void (await offerAndPress('hand_stop', { conversation }));

/** One press at a time, and the sentence of one that did not go through. */
export function useHandPress() {
  const t = useTranslations('macHandTalk');
  const lookup = useFailureLookup();
  const isPressing = useRef(false);
  const [pressing, setPressing] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  /** `key` names the press, for the button that shows it is under way. */
  const press = async <Name extends HandAct>(key: string, begin: () => HandPressed<Name>): Promise<{ did: Acts[Name]['did'] } | null> => {
    if (isPressing.current) return null;
    isPressing.current = true;
    setPressing(key);
    setFailure(null);
    const ended = await endingOf(begin());
    isPressing.current = false;
    setPressing(null);
    if (ended.kind === 'done') return { did: ended.did };
    setFailure(ended.kind === 'unknown' ? t('pressUnknown') : lookup(ended.failure.code) ?? t('pressFailed'));
    return null;
  };
  return { press, pressing, failure };
}
