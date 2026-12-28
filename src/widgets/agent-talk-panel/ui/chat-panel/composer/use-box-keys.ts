import { useMemo, useState, type KeyboardEvent } from 'react';

import type { TalkEvent } from '@/features/agent-talk';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

import { splitAppRequest } from '../../request-parts';

interface BoxKeysOf {
  events: readonly TalkEvent[];
  draft: string;
  setDraft: (draft: string) => void;
  /** The agent works on a turn, and nothing of it waits for the person. */
  isWorking: boolean;
  /** The turn is on its way to stop. */
  isStopping: boolean;
  stop: () => void;
  /** `null` where the conversation cannot take another mode now. */
  nextMode: (() => void) | null;
}

/** What the person wrote in this conversation, the oldest first; the same words sent twice in a row once. */
function wordsOf(events: readonly TalkEvent[]): string[] {
  const words = events.flatMap((event) => (event.kind === 'user' && !event.shown ? [splitAppRequest(event.text).lead] : []));
  return words.filter((one, at) => one !== words[at - 1]);
}

/**
 * The keys that a program in a terminal takes at its input line, taken by the message box: Escape stops the turn,
 * the arrows bring back what was sent, and Shift+Tab changes the mode.
 */
export function useBoxKeys({ events, draft, setDraft, isWorking, isStopping, stop, nextMode }: BoxKeysOf) {
  const words = useMemo(() => wordsOf(events), [events]);
  /** Which of `words` stands in the box, and what the person had written before. */
  const [recalled, setRecalled] = useState<{ at: number; draft: string } | null>(null);
  const stands = recalled !== null && words[recalled.at] === draft ? recalled : null;

  const recall = (key: 'ArrowUp' | 'ArrowDown', box: HTMLTextAreaElement): boolean => {
    const { selectionStart: at, selectionEnd } = box;
    if (at !== selectionEnd) return false;
    if (stands === null) {
      // On its way up through what is written the cursor comes to its beginning first.
      if (key === 'ArrowDown' || at !== 0 || words.length === 0) return false;
      setRecalled({ at: words.length - 1, draft });
      setDraft(words.at(-1)!);
      return true;
    }
    // Within recalled words that the person moved into, the arrows move the cursor.
    if (at !== 0 && at !== draft.length) return false;
    const next = stands.at + (key === 'ArrowUp' ? -1 : 1);
    if (next >= words.length) {
      setRecalled(null);
      setDraft(stands.draft);
    } else if (next >= 0) {
      setRecalled({ ...stands, at: next });
      setDraft(words[next]!);
    }
    return true;
  };

  return (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (isImeComposing(event) || event.metaKey || event.ctrlKey || event.altKey) return false;
    const { key, shiftKey, repeat } = event;
    const takes = () => {
      event.preventDefault();
      event.stopPropagation();
      return true;
    };
    if (key === 'Escape' && !shiftKey && isWorking) {
      if (!repeat && !isStopping) stop();
      return takes();
    }
    if (key === 'Tab' && shiftKey && nextMode !== null) {
      if (!repeat) nextMode();
      return takes();
    }
    if ((key === 'ArrowUp' || key === 'ArrowDown') && !shiftKey) return recall(key, event.currentTarget) && takes();
    return false;
  };
}
