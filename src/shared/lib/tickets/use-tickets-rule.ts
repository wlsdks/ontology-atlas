import { useCallback, useEffect, useState } from 'react';

import type { TicketsRuleOutput } from '@/shared/contract/tickets';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { call } from '@/shared/lib/atlas-client/call';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';

export type RuleAdded = 'added' | 'file-changed' | 'failed';
/** `changed`: what was added does not stand there as it was added, or a file changed at that moment. */
export type RuleTakenBack = { kind: 'taken-back'; from: string[]; left: string[] } | { kind: 'changed' | 'failed' };

/** An Undo on a notice outlives the screen that offered it, and the screen that is there by then shows the files too. */
const shownBy = new Set<(repositoryPath: string) => void>();
const filesMoved = (repositoryPath: string) => shownBy.forEach((reads) => reads(repositoryPath));

/**
 * The rule that asks agents to write tickets; `null` until it is read. A file that changed since is read again and nothing is added.
 * `takeBack` is its Undo, for as long as Atlas stays open.
 */
export function useTicketsRule(repositoryPath: string): { rule: TicketsRuleOutput | null; add: () => Promise<RuleAdded>; takeBack: () => Promise<RuleTakenBack> } {
  const [rule, setRule] = useState<TicketsRuleOutput | null>(null);
  const read = useCallback(async () => {
    const reply = await call('tickets_rule', { repositoryPath });
    return reply.kind === 'ok' ? reply.value : ({ kind: 'unread', why: 'unreadable' } as const);
  }, [repositoryPath]);
  useEffect(() => {
    let isAsked = true;
    const reads = (moved: string) => {
      if (moved === repositoryPath) void read().then((next) => isAsked && setRule(next));
    };
    shownBy.add(reads);
    reads(repositoryPath);
    return () => {
      isAsked = false;
      shownBy.delete(reads);
    };
  }, [read, repositoryPath]);
  const add = async (): Promise<RuleAdded> => {
    if (rule?.kind !== 'read') return 'failed';
    const pressed = await withinAppWriteWindow(repositoryPath, () => offerAndPress('tickets_rule_add', { repositoryPath, seen: rule.seen }));
    const became = pressed.kind === 'ok' ? pressed.value[0] : null;
    const code = pressed.kind === 'failed' ? pressed.failure.code : became?.kind === 'not-done' ? became.failure.code : null;
    // Whatever became of it, the files tell what the page may show next.
    filesMoved(repositoryPath);
    if (became?.kind === 'done' || code === 'tickets-rule-already-there') return 'added';
    return code === 'tickets-rule-file-changed' ? 'file-changed' : 'failed';
  };
  const takeBack = async (): Promise<RuleTakenBack> => {
    const pressed = await withinAppWriteWindow(repositoryPath, () => offerAndPress('tickets_rule_take_back', { repositoryPath }));
    const became = pressed.kind === 'ok' ? pressed.value[0] : null;
    const code = pressed.kind === 'failed' ? pressed.failure.code : became?.kind === 'not-done' ? became.failure.code : null;
    filesMoved(repositoryPath);
    if (became?.kind === 'done') return { kind: 'taken-back', ...became.did };
    return { kind: code === 'tickets-rule-file-changed' || code === 'tickets-rule-nothing-added' ? 'changed' : 'failed' };
  };
  return { rule, add, takeBack };
}
