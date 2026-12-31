export interface PutAway {
  /** The keys that stand in the line of their project. */
  away: readonly string[];
  /** Those that go there now: they leave their place, are shown under the line, and the line shuts over them. */
  move: { keys: readonly string[]; phase: 'leaves' | 'shown' | 'shuts' } | null;
  /** What came of the tasks was known already, so whoever goes now goes by the clock. */
  wasKnown: boolean;
}

export interface PutAwayNow {
  wanted: ReadonlySet<string>;
  listed: ReadonlySet<string>;
  /** The person's hand is in the list. */
  held: boolean;
  isInFront: boolean;
  isKnown: boolean;
  /** Reduced motion places it at once. */
  isMoving: boolean;
}

const isSame = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((key, index) => key === b[index]);

/** The same object where nothing changes. Under the hand none comes and none goes; behind other windows none goes away. O(keys). */
export function nextPutAway(before: PutAway, { wanted, listed, held, isInFront, isKnown, isMoving }: PutAwayNow): PutAway {
  const stays = before.away.filter((key) => listed.has(key) && (held || wanted.has(key)));
  const there = new Set(stays);
  const movedKeys = before.move?.keys.filter((key) => there.has(key)) ?? [];
  const isByClock = before.wasKnown && isKnown;
  const mayGo = !held && (isInFront || !isByClock) && movedKeys.length === 0;
  const goes = mayGo ? [...wanted].filter((key) => listed.has(key) && !there.has(key)) : [];
  const away = [...stays, ...goes];
  const move = goes.length > 0 && isByClock && isMoving ? { keys: goes, phase: 'leaves' as const } : movedKeys.length > 0 ? { keys: movedKeys, phase: before.move!.phase } : null;
  const isSameMove = move === null ? before.move === null : before.move !== null && move.phase === before.move.phase && isSame(move.keys, before.move.keys);
  return isSameMove && before.wasKnown === isKnown && isSame(away, before.away) ? before : { away, move, wasKnown: isKnown };
}
