import type { TalksOf } from '@/shared/contract/task-asks';

import { pageTalkWire } from '../talk/page-talk-wire';

/** Whether the conversation `opened` is answered by the account that a new one would begin on. Also where that cannot be told. */
export async function isOnTheChosenAccount(of: TalksOf, opened: string): Promise<boolean> {
  const [its, chosen] = await Promise.all([pageTalkWire.account(of, opened), pageTalkWire.account(of, null)]);
  if (its === null || chosen === null) return true;
  return its.kind === 'of-the-list' && chosen.kind === 'of-the-list' ? its.name === chosen.name : its.kind === chosen.kind;
}
