/** The bytes Claude Code reads at session start before and after a Keep adds its index line. */
export function sessionStartBytes(loadedBytes: number, bytesAdded: number): { from: number; to: number } {
  return { from: loadedBytes, to: loadedBytes + bytesAdded };
}
