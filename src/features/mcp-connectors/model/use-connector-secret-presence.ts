import { useCallback, useEffect, useMemo, useState } from 'react';

import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import {
  connectorSecretStatus,
  subscribeConnectorSecretChange,
} from '@/shared/lib/connectors/tauri-connector-secrets';

import { ownRefs } from './connector-secrets';

/**
 * Whether each keychain reference has a token behind it. Read at the panel because the row decides
 * whether the switch may turn on. A reference that is not in the map has not been answered yet:
 * calling it missing would call a healthy connector broken, and calling it present would let one
 * without a token be switched on.
 */
export function useConnectorSecretPresence(
  connectors: readonly ConnectorRecord[],
): ReadonlyMap<string, boolean> {
  const refs = useMemo(
    () => connectors.flatMap((connector) => ownRefs(connector.id, [...connector.env, ...connector.headers])),
    [connectors],
  );
  const key = refs.join('\u0000');
  const [stored, setStored] = useState<ReadonlyMap<string, boolean>>(() => new Map());

  const read = useCallback(async () => {
    const references = key.split('\u0000').filter(Boolean);
    const answers = await Promise.allSettled(references.map((reference) => connectorSecretStatus(reference)));
    // A read that failed counts as absent, as Rust already answers for a locked keychain.
    return new Map(references.map((reference, index) => {
      const answer = answers[index]!;
      return [reference, answer.status === 'fulfilled' && answer.value?.stored === true] as const;
    }));
  }, [key]);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void read().then((next) => {
        if (!cancelled) setStored(next);
      });
    };
    refresh();
    // A token saved from another panel changes what this one says; only the re-ask moment is
    // shared, the keychain stays the source of truth.
    const stop = subscribeConnectorSecretChange(refresh);
    return () => {
      cancelled = true;
      stop();
    };
  }, [read]);

  return stored;
}
