/** The line the checking conversation ends with (`src-tauri/crates/workarounds/src/briefs.rs`). */
const CHECK_RESULT_PREFIX = 'ATLAS-CHECK-RESULT';

/**
 * The checking conversation's result line, as it wrote it, or null when it wrote none. The last one
 * counts, since the brief quotes the format first; Rust reads the line and judges a malformed one.
 */
export function checkLineOf(agentText: string): string | null {
  const lines = agentText
    .split('\n')
    .map((line) => line.trim().replace(/^`+|`+$/g, '').trim())
    .filter((line) => line.startsWith(CHECK_RESULT_PREFIX));
  return lines.at(-1) ?? null;
}
