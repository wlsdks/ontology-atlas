/**
 * The program-size gate's judgement, kept apart from the measuring so a test can hold it: the Rust
 * MCP program may not grow past its ceiling, and the size without the parser grammars is reported
 * beside it against its goal without failing the run (spec `2026-11-27-mcp-server-in-rust.md`,
 * Risk 3).
 */

const MIB = 1024 * 1024;

/** The release program fails the gate above this size, grammars included. */
export const CEILING_MIB = 20;

/** The size without the grammars the program is aimed at; reported, never gated. */
export const GOAL_WITHOUT_GRAMMARS_MIB = 10;

/**
 * @param {{ rustBytes: number, grammarBytes: number | null }} sizes
 *   `grammarBytes` is what the grammars' compiled objects add to the Rust program, `null` when it
 *   could not be read on this machine.
 */
export function programSizeVerdict({ rustBytes, grammarBytes }) {
  const withoutGrammarsBytes = grammarBytes === null ? null : rustBytes - grammarBytes;
  return {
    passes: rustBytes <= CEILING_MIB * MIB,
    rustMib: rustBytes / MIB,
    withoutGrammarsMib: withoutGrammarsBytes === null ? null : withoutGrammarsBytes / MIB,
    withoutGrammarsGoalMet:
      withoutGrammarsBytes === null ? null : withoutGrammarsBytes <= GOAL_WITHOUT_GRAMMARS_MIB * MIB,
  };
}

/** The `dec` column (total bytes) of each member line `size` prints for an archive, summed. */
export function sumSizeOutput(text) {
  let total = 0;
  for (const line of text.split('\n').slice(1)) {
    const columns = line.trim().split(/\s+/);
    const dec = Number(columns[4]);
    if (columns.length >= 5 && Number.isInteger(dec)) total += dec;
  }
  return total;
}
