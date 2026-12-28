/** What a stamp says of an answer: which writing it was read after, or that nobody could say. */
export type Stamp = { kind: 'known'; stamp: string | null } | { kind: 'unknown' };

interface Stamped<Answer> {
  readStamp: () => Promise<Stamp>;
  /** `before` is the answer that stands. A throw keeps it. */
  read: (before: Answer | null) => Promise<Answer>;
  /** How long an answer stands though its stamp did not move, for what no stamp tells. */
  beatMs: number;
  now: () => number;
}

/**
 * An answer that is read again only when its stamp moved, its beat came or somebody asked. The stamp is taken
 * before the read, so what is written during the read is seen by the next look.
 */
export function createStampedRead<Answer>({ readStamp, read, beatMs, now }: Stamped<Answer>) {
  let kept: { answer: Answer; stamp: Stamp; atMs: number } | null = null;
  let isAsked = false;
  const stands = (stamp: Stamp) =>
    kept !== null && !isAsked && now() - kept.atMs < beatMs && stamp.kind === 'known' && kept.stamp.kind === 'known' && stamp.stamp === kept.stamp.stamp;
  return {
    /** The answer as it is now: the one that stands, the same object, while nothing says it is old. */
    async look(): Promise<Answer> {
      const stamp = await readStamp();
      if (kept && stands(stamp)) return kept.answer;
      const atMs = now();
      isAsked = false;
      try {
        kept = { answer: await read(kept?.answer ?? null), stamp, atMs };
      } catch (refusal) {
        isAsked = true;
        throw refusal;
      }
      return kept.answer;
    },
    /** The next look reads whatever the stamp says. */
    readNext() {
      isAsked = true;
    },
  };
}
