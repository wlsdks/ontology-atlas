/**
 * Whether a header's meta fits on the bar's row beside everything else at their natural widths.
 * The sum does not depend on where the meta stands now, so moving it under the bar and back gives
 * the same answer: no flip-flop at the edge.
 *
 * Complexity: O(k) for k other row children.
 */
export interface MetaFitInput {
  /** From the row's left edge to the title's right edge (padding and folder crumb included). */
  titleEnd: number;
  /** The gap inside the crumbs and the meta's own left margin, which stand before the meta. */
  metaLead: number;
  /** The meta's natural width. */
  metaWidth: number;
  /** The row's gap and each other child's natural width (tabs, actions). */
  rowGap: number;
  others: readonly number[];
  /** The row's right padding. */
  paddingRight: number;
  /** The row's width, padding included. */
  rowWidth: number;
}

export function metaFitsInline(input: MetaFitInput): boolean {
  const others = input.others.reduce((sum, width) => sum + input.rowGap + width, 0);
  return input.titleEnd + input.metaLead + input.metaWidth + others + input.paddingRight <= input.rowWidth + 0.5;
}
