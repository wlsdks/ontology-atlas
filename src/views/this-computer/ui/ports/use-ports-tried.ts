import { useEffect, useState } from 'react';

import { call } from '@/shared/lib/atlas-client/call';
import { afterRest } from '@/shared/lib/scheduling/delays';

import type { Tried } from '../../model/ports';

/** A number is tried once the hand rests. */
const RESTS_MS = 200;
const NONE: Tried = new Map();

/** What trying `ports` told, tried again at each `reading` and not while the page is hidden. */
export function usePortsTried(reading: unknown, ports: readonly number[], { isTyping, visible }: { isTyping: boolean; visible: boolean }): Tried {
  const [tried, setTried] = useState<Tried>(NONE);
  const asked = ports.join();
  useEffect(() => {
    if (!visible || asked === '') return undefined;
    let isOver = false;
    const cancel = afterRest(() => {
      void call('work_status_ports_free', { ports: asked.split(',').map(Number) }).then((reply) => {
        if (!isOver && reply.kind === 'ok') setTried(new Map(reply.value.map(({ port, state }) => [port, state])));
      });
    }, isTyping ? RESTS_MS : 0);
    return () => {
      isOver = true;
      cancel();
    };
  }, [reading, asked, isTyping, visible]);
  return tried;
}
