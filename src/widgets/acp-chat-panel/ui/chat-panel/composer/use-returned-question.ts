import { useState, type Dispatch, type SetStateAction } from 'react';

import type { FailedRequest } from '@/features/acp-session';

import { splitAppRequest } from '../../request-parts';
import type { SeatedDetail } from '../chat-panel-props';

/** Puts a person's question back in an empty box once, when it failed before the agent did anything with it. */
export function useReturnedQuestion({ failed, draft, setDraft, setSeatedDetail, markTyped }: {
  failed: FailedRequest | null;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  setSeatedDetail: Dispatch<SetStateAction<SeatedDetail | null>>;
  markTyped: () => void;
}): void {
  const [seenId, setSeenId] = useState<string | null>(null);
  if (!failed || failed.id === seenId) return;
  setSeenId(failed.id);
  if (!failed.fromPerson || failed.begun || draft.trim()) return;
  const { lead, detail } = splitAppRequest(failed.text);
  setDraft(lead);
  setSeatedDetail(detail ? { lead, detail, full: failed.text } : null);
  markTyped();
}
