/**
 * Sends one text at a time, so keys arrive in the order they were pressed; what is typed while one is on
 * its way goes together in the next.
 */
export function typedInOrder(write: (text: string) => Promise<void>, onResult: (problem: unknown) => void): (text: string) => void {
  let waiting = '';
  let isSending = false;
  async function sendAll() {
    isSending = true;
    while (waiting) {
      const text = waiting;
      waiting = '';
      await write(text).then(
        () => onResult(null),
        (problem: unknown) => onResult(problem ?? new Error('The terminal refused the text.')),
      );
    }
    isSending = false;
  }
  return (text) => {
    waiting += text;
    if (!isSending) void sendAll();
  };
}
