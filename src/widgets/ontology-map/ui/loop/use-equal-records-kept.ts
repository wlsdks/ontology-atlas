import { useState } from "react";

/** Whether `a` and `b` hold, in order, records whose own fields are equal (`Object.is`); O(total fields). */
export function sameFlatRecords(a: readonly object[], b: readonly object[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i] as Record<string, unknown>;
    const right = b[i] as Record<string, unknown>;
    if (left === right) continue;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) return false;
    for (const key of keys) if (!Object.hasOwn(right, key) || !Object.is(left[key], right[key])) return false;
  }
  return true;
}

/**
 * `records`, or the list returned before while `records` re-derives it field for field in the same
 * `scope`. A folder's publishes and the facts computed after its read hand the map new arrays of an
 * unchanged graph, and the world rebuilds whole on their identity.
 */
export function useEqualRecordsKept<L extends readonly object[]>(records: L, scope: string | null): L {
  const [held, setHeld] = useState({ seen: records, kept: records, scope });
  if (held.seen === records && held.scope === scope) return held.kept;
  const kept = held.scope === scope && sameFlatRecords(held.kept, records) ? held.kept : records;
  setHeld({ seen: records, kept, scope });
  return kept;
}
