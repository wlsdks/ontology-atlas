import { useState } from 'react';

import type { FailedRequest } from '@/features/acp-session';
import { giveBack, type MessageBox } from '@/shared/lib/agent-chat/message-box';

import { splitAppRequest } from '../../request-parts';

/** Puts a person's question back in an empty box once, when it failed before the agent did anything with it. */
export function useReturnedQuestion({ failed, draft, setBox }: {
  failed: FailedRequest | null;
  draft: string;
  setBox: (next: (box: MessageBox) => MessageBox) => void;
}): void {
  const [seenId, setSeenId] = useState<string | null>(null);
  if (!failed || failed.id === seenId) return;
  setSeenId(failed.id);
  if (!failed.fromPerson || failed.begun || draft.trim()) return;
  const { lead, detail } = splitAppRequest(failed.text);
  // They sent this sentence, so it counts as theirs; only the part below it is the app's.
  setBox((box) => giveBack(box, lead, detail ? { lead: '', detail, full: failed.text } : null));
}
