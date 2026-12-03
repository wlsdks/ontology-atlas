/**
 * Which sentence heads the Sources progress band. A source whose page is stale or read in part still
 * has a page, so "no source has a wiki page" is said only when none has one at all.
 */
export function progressSentence(counts: { compiled: number; checking: number; stale: number; partial: number }): "first" | "noneCurrent" | "covered" {
  if (counts.compiled > 0 || counts.checking > 0) return "covered";
  return counts.stale > 0 || counts.partial > 0 ? "noneCurrent" : "first";
}
