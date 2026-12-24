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
    const change = (edit: (answers: Map<string, KeychainAnswer>) => void) => setHeld((now) => {
      if (now.key !== key) return now;
      const answers = new Map(now.answers);
      edit(answers);
      return { key, answers };
    });
    const newestQuestion = new Map<string, symbol>();
    const ask = (reference: string) => {
      const question = Symbol(reference);
      newestQuestion.set(reference, question);
      // An answer to an older question may be from before the token was saved or deleted.
      const keep = (answer: KeychainAnswer) => {
        if (newestQuestion.get(reference) === question) change((answers) => answers.set(reference, answer));
      };
      // A read that failed counts as missing, as Rust already answers for a locked keychain.
      const answered = connectorSecretStatus(reference)
        .then((status): KeychainAnswer => (status?.stored === true ? 'stored' : 'missing'), (): KeychainAnswer => 'missing');
      void answered.then(keep);
      void withTimeout(answered, KEYCHAIN_ANSWER_LIMIT_MS).catch(() => keep('late'));
    };
    references.forEach(ask);
    // A token saved or deleted from any panel makes what was said of it out of date, and of no other;
    // the keychain stays the source of truth.
    const stop = subscribeConnectorSecretChange((reference) => {
      if (!newestQuestion.has(reference)) return;
      change((answers) => answers.delete(reference));
      ask(reference);
    });
    return () => {
      newestQuestion.clear();
      stop();
    };
  }, [key]);

  return held.answers;
}
