/** UTF-16 code-unit order, the order the layout and the wire sort ids in. */
export function byId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
