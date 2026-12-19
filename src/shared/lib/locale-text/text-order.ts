/**
 * The order for text no screen language may change: ids, slugs, paths, keys and dates. It is
 * Rust's `compare_text` (`src-tauri/crates/answer-format/src/collation.rs`), so a list either side
 * sorts comes out the same, on any computer.
 */
export const compareText = new Intl.Collator('en').compare;

type TextOrder = (left: string, right: string) => number;

const nameOrders = new Map<string, TextOrder>();

/** The order for names a person reads: their screen's language, not the computer's. */
export function nameOrder(locale: string): TextOrder {
  let order = nameOrders.get(locale);
  if (!order) nameOrders.set(locale, (order = new Intl.Collator(locale).compare));
  return order;
}
