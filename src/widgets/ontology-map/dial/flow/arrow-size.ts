import type { DialTokens } from "../dial-shapes";

const SMALLEST_HEAD_PX = 8;

export function flowHeadSize(tokens: Pick<DialTokens, "flowHeadBasePx" | "flowHeadGain">, w0: number, w1: number): number {
  return Math.max(SMALLEST_HEAD_PX, tokens.flowHeadBasePx + tokens.flowHeadGain * Math.max(w0, w1));
}
