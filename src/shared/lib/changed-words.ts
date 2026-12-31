/** Two texts that share less than this of their letters say nothing by their common words. */
const SHARED_MIN = 0.4;
/** The comparison is O(words × words). */
const WORDS_MAX = 300;

export interface WordRun {
  text: string;
  is: 'same' | 'removed' | 'added';
}

const wordsOf = (text: string) => text.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];

const lettersIn = (text: string) => text.replace(/\s+/g, '').length;

/** Neighbouring changes read as one: with nothing but spaces between them, the old words stand before the new ones. O(runs). */
function inStretches(runs: readonly WordRun[]): WordRun[] {
  const joined: WordRun[] = [];
  let [removed, added] = ['', ''];
  const close = () => {
    if (removed) joined.push({ text: removed, is: 'removed' });
    if (added) joined.push({ text: added, is: 'added' });
    [removed, added] = ['', ''];
  };
  runs.forEach(({ text, is }, at) => {
    const isBetween = is === 'same' && text.trim() === '' && removed !== '' && added !== '' && at < runs.length - 1;
    if (is === 'same' && !isBetween) {
      close();
      joined.push({ text, is });
      return;
    }
    if (is !== 'added') removed += text;
    if (is !== 'removed') added += text;
  });
  close();
  return joined;
}

/** `before` and `now` as one text of runs, by their longest common order; `null` where they are too long or share too little. */
export function changedWords(before: string, now: string): WordRun[] | null {
  const [old, next] = [wordsOf(before), wordsOf(now)];
  if (old.length === 0 || next.length === 0 || old.length > WORDS_MAX || next.length > WORDS_MAX) return null;
  const common = Array.from({ length: old.length + 1 }, () => new Uint16Array(next.length + 1));
  for (let i = old.length - 1; i >= 0; i -= 1) {
    for (let j = next.length - 1; j >= 0; j -= 1) {
      common[i]![j] = old[i] === next[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const runs: WordRun[] = [];
  const append = (text: string, is: WordRun['is']) => {
    const last = runs.at(-1);
    if (last?.is === is) last.text += text;
    else runs.push({ text, is });
  };
  let [i, j] = [0, 0];
  while (i < old.length || j < next.length) {
    if (i < old.length && j < next.length && old[i] === next[j]) {
      append(old[i]!, 'same');
      i += 1;
      j += 1;
    } else if (j >= next.length || (i < old.length && common[i + 1]![j]! >= common[i]![j + 1]!)) {
      append(old[i]!, 'removed');
      i += 1;
    } else {
      append(next[j]!, 'added');
      j += 1;
    }
  }
  const shared = lettersIn(runs.filter(({ is }) => is === 'same').map(({ text }) => text).join(''));
  return shared / Math.max(lettersIn(before), lettersIn(now)) < SHARED_MIN ? null : inStretches(runs);
}
