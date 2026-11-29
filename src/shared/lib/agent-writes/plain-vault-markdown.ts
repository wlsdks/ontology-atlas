/**
 * Coding agents load these as instructions. `agent-instruction-files.contract.test.ts` holds this
 * list to the stems the script server refused and to the Rust list in `confined-files`.
 */
const AGENT_INSTRUCTION_FILE_STEMS: ReadonlySet<string> = new Set(['agents', 'agents.override', 'claude', 'claude.local', 'gemini']);

export const HIDDEN_OR_CONTROL_CHARACTER = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

function isAgentInstructionFile(fileName: string): boolean {
  const name = fileName.normalize('NFKC').toLowerCase();
  const stem = name.includes('.') ? name.slice(0, name.lastIndexOf('.')) : name;
  return AGENT_INSTRUCTION_FILE_STEMS.has(stem) || AGENT_INSTRUCTION_FILE_STEMS.has(name);
}

/**
 * Whether the path below the vault root, as segments, names a Markdown file an agent may write
 * without a card: never `..`, a dot-prefixed or hidden-character segment, another extension (in a
 * code repository opened as a vault a Makefile is in the folder too), or an agent instruction file.
 * A segment is split again at `\` as well as `/`: Windows reads `capabilities\CLAUDE.md` as a
 * folder and a file, whichever separator the caller split on.
 */
export function isPlainVaultMarkdown(pathSegments: readonly string[]): boolean {
  const segments = pathSegments.flatMap((segment) => segment.split(/[\\/]/));
  if (segments.length === 0) return false;
  if (segments.some((segment) => segment === '' || segment === '..' || segment.startsWith('.') || HIDDEN_OR_CONTROL_CHARACTER.test(segment))) {
    return false;
  }
  const fileName = segments[segments.length - 1];
  return fileName.endsWith('.md') && !isAgentInstructionFile(fileName);
}
