export function ladderStep(n: number): number {
  if (n < 2) return 0;
  return Math.min(5, Math.floor(Math.log2(n)));
}
