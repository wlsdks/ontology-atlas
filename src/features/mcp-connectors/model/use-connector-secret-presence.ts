import { useEffect, useMemo, useState } from 'react';

import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import {
  connectorSecretStatus,
  subscribeConnectorSecretChange,
} from '@/shared/lib/connectors/tauri-connector-secrets';
import { withTimeout } from '@/shared/lib/scheduling/with-timeout';

import { ownRefs } from './connector-secrets';

/** What the keychain said of one reference; `late` while it has not answered within the limit. */
export type KeychainAnswer = 'stored' | 'missing' | 'late';

/** How long a row waits for the keychain, which may be asking the person for access, before it says so. */
const KEYCHAIN_ANSWER_LIMIT_MS = 5_000;

const NO_ANSWERS: ReadonlyMap<string, KeychainAnswer> = new Map();

/**
 * What the keychain says of each reference, read at the panel because the row decides whether the
 * switch may turn on. A reference that is not in the map is still being asked: calling it missing
 * would call a healthy connector broken, and calling it stored would let one without a token be
 * switched on. Each answer is kept as it comes, so a reference that never answers holds only its
 * own connector; an answer after the limit still counts.
 */
export function useConnectorSecretPresence(
  connectors: readonly ConnectorRecord[],
): ReadonlyMap<string, KeychainAnswer> {
  const refs = useMemo(
    () => connectors.flatMap((connector) => ownRefs(connector.id, [...connector.env, ...connector.headers])),
    [connectors],
  );
  const key = refs.join('\u0000');
  const [held, setHeld] = useState({ key, answers: NO_ANSWERS });
  // A reference that left the list takes its answer with it, so one that returns is asked again.
  if (held.key !== key) {
    setHeld({ key, answers: new Map([...held.answers].filter(([reference]) => refs.includes(reference))) });
  }

  useEffect(() => {
    const references = key.split('\u0000').filter(Boolean);
    let round = 0;
    const ask = () => {
      const asked = (round += 1);
      for (const reference of references) {
        // An answer to an older question may be from before the token was saved or deleted.
        const keep = (answer: KeychainAnswer) => {
          if (asked === round) setHeld((now) => (now.key === key ? { key, answers: new Map(now.answers).set(reference, answer) } : now));
        };
        // A read that failed counts as missing, as Rust already answers for a locked keychain.
        const answered = connectorSecretStatus(reference)
          .then((status): KeychainAnswer => (status?.stored === true ? 'stored' : 'missing'), (): KeychainAnswer => 'missing');
        void answered.then(keep);
        void withTimeout(answered, KEYCHAIN_ANSWER_LIMIT_MS).catch(() => keep('late'));
      }
    };
    ask();
    // A token saved from another panel changes what this one says; only the re-ask moment is
    // shared, the keychain stays the source of truth.
    const stop = subscribeConnectorSecretChange(ask);
    return () => {
      round = 0;
      stop();
    };
  }, [key]);

  return held.answers;
}
