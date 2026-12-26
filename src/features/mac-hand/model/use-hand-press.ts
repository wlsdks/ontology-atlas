import { useTranslations } from 'use-intl';
import { useRef, useState } from 'react';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import type { Acts, Sent } from '@/shared/lib/atlas-client/call';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';

import type {} from '../contract';

type HandAct = Extract<keyof Acts, `hand_${string}`>;
export type Did<Name extends HandAct> = { kind: 'done'; did: Acts[Name]['did'] } | { kind: 'not-done'; code: string } | { kind: 'unknown' };

export async function pressHand<Name extends HandAct>(name: Name, input: Sent<Acts[Name]['input']>): Promise<Did<Name>> {
  const pressed = await offerAndPress(name, input);
  if (pressed.kind === 'failed') return { kind: 'not-done', code: pressed.failure.code };
  const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
  if (became === undefined || became.kind === 'unknown') return { kind: 'unknown' };
  return became.kind === 'done' ? { kind: 'done', did: became.did } : { kind: 'not-done', code: became.failure.code };
}

/** One press at a time, and the sentence of one that did not go through. */
export function useHandPress() {
  const t = useTranslations('macHandTalk');
  const lookup = useFailureLookup();
  const isPressing = useRef(false);
  const [pressing, setPressing] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  /** `key` names the press, for the button that shows it is under way. */
  const press = async <Name extends HandAct>(key: string, name: Name, input: Sent<Acts[Name]['input']>): Promise<{ did: Acts[Name]['did'] } | null> => {
    if (isPressing.current) return null;
    isPressing.current = true;
    setPressing(key);
    setFailure(null);
    const did = await pressHand(name, input);
    isPressing.current = false;
    setPressing(null);
    if (did.kind === 'done') return { did: did.did };
    setFailure(did.kind === 'unknown' ? t('pressUnknown') : lookup(did.code) ?? t('pressFailed'));
    return null;
  };
  return { press, pressing, failure };
}
