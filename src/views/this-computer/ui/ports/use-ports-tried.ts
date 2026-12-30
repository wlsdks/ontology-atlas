import { useEffect, useState } from 'react';

import { call } from '@/shared/lib/atlas-client/call';
import { afterRest } from '@/shared/lib/scheduling/delays';

import type { Tried } from '../../model/ports';

/** A number is tried once the hand rests. */
const RESTS_MS = 200;
const NONE: { tried: Tried; freed: string } = { tried: new Map(), freed: '' };

/** What trying `ports` told, tried again at each `reading`, once a stop has `freed` some, and not while the page is hidden. */
export function usePortsTried(reading: unknown, ports: readonly number[], { isTyping, visible, freed }: { isTyping: boolean; visible: boolean; freed: readonly number[] }): Tried {
  const [kept, setKept] = useState(NONE);
  const asked = ports.join();
  const freedNow = freed.join();
  useEffect(() => {
    if (!visible || asked === '') return undefined;
    let isOver = false;
    const cancel = afterRest(() => {
      void call('work_status_ports_free', { ports: asked.split(',').map(Number) }).then((reply) => {
        if (!isOver && reply.kind === 'ok') setKept({ freed: freedNow, tried: new Map(reply.value.map(({ port, state }) => [port, state])) });
      });
    }, isTyping ? RESTS_MS : 0);
    return () => {
      isOver = true;
      cancel();
    };
  }, [reading, asked, isTyping, visible, freedNow]);
  // Tried before the stop, they still read as taken.
  return kept.freed === freedNow ? kept.tried : new Map([...kept.tried, ...freed.map((port) => [port, 'free'] as const)]);
}
