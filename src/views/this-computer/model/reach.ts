/** The shares of this computer a scale may reach to, each about a quarter above the one before. */
const STEPS = [0.025, 0.032, 0.04, 0.05, 0.063, 0.08, 0.1, 0.125, 0.16, 0.2, 0.25, 0.32, 0.4, 0.5, 0.63, 0.8, 1];
/** How far under a step the longest must stay before the scale comes down to it. */
const CLEARLY_UNDER = 1.1;
const stepOver = (share: number) => STEPS.find((step) => step >= share) ?? share;

/** Up at once, so that no bar is cut; down only when every one of `peaks` is clearly under the lower step. */
export function reachAfter(before: number, peaks: readonly number[]): number {
  const longest = Math.max(0, ...peaks);
  if (longest > before) return stepOver(longest);
  return Math.min(before, stepOver(longest * CLEARLY_UNDER));
}
