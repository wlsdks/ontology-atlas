/** The start of `text`, at most `units` long, never ending in half an emoji, which JSON readers in Rust refuse. */
export function cutText(text: string, units: number): string {
  const cut = text.slice(0, units);
  return cut.length < text.length && /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}
