/**
 * Hands back the object a stage returned last time when its content is equal, so work keyed by
 * identity downstream stops at the stage where nothing changed. Compare here, where a value is
 * made; a consumer then needs only `===`.
 */

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function sameValue(a: unknown, b: unknown, depth: number): boolean {
  if (Object.is(a, b)) return true;
  if (depth === 0) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, at) => sameValue(value, b[at], depth - 1));
  }
  if (!isPlain(a) || !isPlain(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key], depth - 1));
}

/**
 * Whether two records hold equal fields: primitives by `Object.is`, and a list or plain record of
 * primitives by its members. Anything nested deeper, or of another class, is equal only as the same object.
 */
export function sameRecord(a: object, b: object): boolean {
  return sameValue(a, b, 2);
}

/**
 * `next` with every item equal to one of `previous` replaced by that object; `previous` itself when
 * that leaves nothing new, moved, added or removed. Items are matched by position, then by `keyOf`.
 * O(items × fields) at most, O(items) pointer reads where the items are already the same objects.
 */
export function keepEqualItems<T extends object>(previous: readonly T[], next: readonly T[], keyOf: (item: T) => unknown): readonly T[] {
  if (previous === next) return previous;
  let changed = previous.length !== next.length;
  let byKey: Map<unknown, T> | null = null;
  const items = next.map((item, at) => {
    let before: T | undefined = previous[at];
    if (before === item) return item;
    if (before === undefined || keyOf(before) !== keyOf(item)) {
      changed = true;
      byKey ??= new Map(previous.map((one) => [keyOf(one), one]));
      before = byKey.get(keyOf(item));
    }
    if (before !== undefined && sameRecord(before, item)) return before;
    changed = true;
    return item;
  });
  return changed ? items : previous;
}

/** `previous` when it holds the same members, whatever their order. */
export function keepEqualSet<T>(previous: ReadonlySet<T>, next: ReadonlySet<T>): ReadonlySet<T> {
  if (previous === next) return previous;
  if (previous.size !== next.size) return next;
  for (const member of next) if (!previous.has(member)) return next;
  return previous;
}

/** Whether the two lists hold one same object in one same place: one folder's lists do from save to save, two folders' never do. */
export function sharesItem(a: readonly object[], b: readonly object[]): boolean {
  return a === b || a.some((item, at) => item === b[at]);
}

/** A stage's memory of its last result: `keep` decides what each new result becomes. */
export function createKeeper<T>(keep: (previous: T, next: T) => T): (next: T) => T {
  let held: { value: T } | null = null;
  return (next) => {
    const value = held ? keep(held.value, next) : next;
    held = { value };
    return value;
  };
}
