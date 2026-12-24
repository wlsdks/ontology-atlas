export interface WholeLines {
  /** `messageId` as the agent sent it: a new message starts a new line, though no line break came. */
  add(text: string, messageId: string | null): void;
  /** The answer is complete, so its last line is too, with no line break after it. */
  end(): void;
}

/** Joins an answer that arrives cut anywhere and hands over each line once it is whole; blank ones are left out. */
export function wholeLines(onLine: (line: string) => void): WholeLines {
  let rest = '';
  let message: string | null = null;
  const hand = (line: string) => {
    const text = line.trim();
    if (text) onLine(text);
  };
  const end = () => {
    const last = rest;
    rest = '';
    hand(last);
  };
  return {
    add: (text, messageId) => {
      if (messageId !== null && message !== null && messageId !== message) end();
      message = messageId ?? message;
      const parts = (rest + text).split('\n');
      rest = parts.pop() ?? '';
      parts.forEach(hand);
    },
    end,
  };
}
