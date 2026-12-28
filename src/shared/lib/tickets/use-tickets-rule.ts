import { useCallback, useEffect, useState } from 'react';

import type { TicketsRuleOutput } from '@/shared/contract/tickets';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { call } from '@/shared/lib/atlas-client/call';

export type RuleAdded = 'added' | 'file-changed' | 'failed';

/** The rule that asks agents to write tickets; `null` until it is read. A file that changed since is read again and nothing is added. */
export function useTicketsRule(repositoryPath: string): { rule: TicketsRuleOutput | null; add: () => Promise<RuleAdded> } {
  const [rule, setRule] = useState<TicketsRuleOutput | null>(null);
  const read = useCallback(async () => {
    const reply = await call('tickets_rule', { repositoryPath });
    return reply.kind === 'ok' ? reply.value : ({ kind: 'unread', why: 'unreadable' } as const);
  }, [repositoryPath]);
  useEffect(() => {
    let isAsked = true;
    void read().then((next) => isAsked && setRule(next));
    return () => {
      isAsked = false;
    };
  }, [read]);
  const add = async (): Promise<RuleAdded> => {
    if (rule?.kind !== 'read') return 'failed';
    const pressed = await offerAndPress('tickets_rule_add', { repositoryPath, seen: rule.seen });
    const became = pressed.kind === 'ok' ? pressed.value[0] : null;
    const code = pressed.kind === 'failed' ? pressed.failure.code : became?.kind === 'not-done' ? became.failure.code : null;
    // Whatever became of it, the file tells what the page may show next.
    setRule(await read());
    if (became?.kind === 'done' || code === 'tickets-rule-already-there') return 'added';
    return code === 'tickets-rule-file-changed' ? 'file-changed' : 'failed';
  };
  return { rule, add };
}
