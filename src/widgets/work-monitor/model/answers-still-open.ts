/**
 * The presses Running keeps: those whose request is still open, or whose row is still on the list
 * saying what came of the press. `answers` itself when none left, so an unchanged record never
 * redraws. O(answers + shown).
 */
export function answersStillOpen<A>(
  answers: ReadonlyMap<string, A>,
  open: ReadonlyMap<string, unknown>,
  shown: readonly string[],
): ReadonlyMap<string, A> {
  if (answers.size === 0) return answers;
  const kept = new Set(shown);
  const keeps = (key: string) => open.has(key) || kept.has(key);
  for (const key of answers.keys()) if (!keeps(key)) return new Map([...answers].filter(([each]) => keeps(each)));
  return answers;
}
