import { useEffect, useState } from 'react';

import { call } from '@/shared/lib/atlas-client/call';
import { afterRest } from '@/shared/lib/scheduling/delays';
import type { PortTried } from '@/shared/lib/work-status/tauri-work-status';

import { COMMON_PORTS } from '../../model/ports';

/** A number is tried once the hand rests. */
const RESTS_MS = 200;

/** What trying the common ports and `typed` told, tried again at each `reading` and not while the page is hidden. */
export function usePortsTried(reading: unknown, typed: number | null, visible: boolean): ReadonlyMap<number, PortTried['state']> {
  const [tried, setTried] = useState<ReadonlyMap<number, PortTried['state']>>(new Map());
  useEffect(() => {
    if (!visible) return undefined;
    let isOver = false;
    const ports = typed === null || COMMON_PORTS.some((port) => port === typed) ? [...COMMON_PORTS] : [...COMMON_PORTS, typed];
    const cancel = afterRest(() => {
      void call('work_status_ports_free', { ports }).then((reply) => {
        if (!isOver && reply.kind === 'ok') setTried(new Map(reply.value.map(({ port, state }) => [port, state])));
      });
    }, typed === null ? 0 : RESTS_MS);
    return () => {
      isOver = true;
      cancel();
    };
  }, [reading, typed, visible]);
  return tried;
}
