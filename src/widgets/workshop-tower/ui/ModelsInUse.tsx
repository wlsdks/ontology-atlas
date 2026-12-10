import type { AgentSessionRow } from '@/shared/lib/work-status/tauri-work-status';

/**
 * The models the listed sessions and their subagents run, by count. Draws nothing until the session
 * read names each session's model (`docs/specs/2026-12-09-workshop-tower.md`, "Models").
 */
export function ModelsInUse(_props: { rows: readonly AgentSessionRow[] }) {
  return null;
}
