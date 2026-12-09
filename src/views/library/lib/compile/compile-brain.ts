import { DEFAULT_COMPILE_BRAIN, type CompileBrain } from "@/shared/lib/preferences/compile-brain-preference";

/**
 * Which brain Compile runs on when this computer has two: a default, not a precedence. Both
 * available draws one picker; the stored answer wins and the coding agent is the default. A stored
 * choice for a brain no longer offered falls back and stops being stored. The stored choice itself
 * lives in `compile-brain-preference.ts`, so the settings sheet reads and resets the same value.
 */

export type { CompileBrain } from "@/shared/lib/preferences/compile-brain-preference";
export { useCompileBrainChoice } from "@/shared/lib/preferences/compile-brain-preference";

export interface CompileBrainInput {
  /** A verified coding agent, a folder path, and its MCP server are all ready. */
  agentAvailable: boolean;
  /** A connect-by-address runner is saved and the chat bridge exists. */
  localAvailable: boolean;
  /** What this machine last chose, or null when nobody has chosen. */
  stored: CompileBrain | null;
}

export interface CompileBrainResolution {
  /** What will actually run. Null when this computer offers neither. */
  brain: CompileBrain | null;
  /** True only when both are available — the one case that draws a picker. */
  choosable: boolean;
  /**
   * True when a stored answer names a brain this computer cannot offer right now.
   *
   * The caller clears it rather than quietly honouring it, so that a person who
   * uninstalled their coding agent is not left with a preference pointing at nothing.
   */
  staleChoice: boolean;
}

export function resolveCompileBrain({
  agentAvailable,
  localAvailable,
  stored,
}: CompileBrainInput): CompileBrainResolution {
  if (agentAvailable && localAvailable) {
    return { brain: stored ?? DEFAULT_COMPILE_BRAIN, choosable: true, staleChoice: false };
  }
  if (agentAvailable) return { brain: "agent", choosable: false, staleChoice: stored === "local" };
  if (localAvailable) return { brain: "local", choosable: false, staleChoice: stored === "agent" };
  return { brain: null, choosable: false, staleChoice: stored !== null };
}
