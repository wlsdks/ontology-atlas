/**
 * What is known of each adapter's own modes, and the only place that says it. Gate-removing modes and
 * local permission profiles are hidden; other unknown modes are labelled, and count as ones that may
 * not ask.
 */

import { GATED_SESSION_MODE } from '../runtime-wiring/runtime-gate';

export interface AcpModeChoice {
  id: string;
  /** The adapter's `_meta.kind`; it outranks the id because the class travels on the kind, not the name. */
  metaKind?: string | null;
}

/** Measured to remove the gate. The line is "does it let things through without asking", not "is it strict": a mode that closes with a rejection (`dontAsk`) fails toward safety and is not here. */
const GATE_REMOVING = new Set([
  'bypasspermissions',
  'acceptedits',
  'agent-full-access',
  // Codex's workspace sandbox permits in-folder edits without an approval request.
  'workspace-write',
  // `agent` sounds normal, but codex launched on it wrote outside the folder with no permission card. `Read-only` does not
  // guard MCP writes, so mode alone never makes Codex eligible for in-app chat (`runtime-gate.ts`).
  'agent',

  // `auto` is advertised to every claude session and its auto-approval never reaches the client as
  // `session/request_permission`; `AUTO_MODE_FALLBACK = "acceptEdits"` moves the session silently.
  'auto',
]);

/** Remove the gate whatever the mode is called: `auto_review` approves for the person and `full_access` stops asking, so the request never arrives. */
const GATE_REMOVING_KINDS = new Set(['auto_review', 'full_access']);

const VERIFIED_SAFE = new Set(['default', 'read-only', 'readonly', 'plan', 'ask']);

/** A mode whose kind is not here is unverified even when its id is measured. */
const VERIFIED_SAFE_KINDS = new Set(['standard', 'plan']);

const normalize = (id: unknown): string =>
  typeof id === 'string' ? id.trim().toLowerCase() : '';

export function isPermissionProfileMode(modeId: string): boolean {
  return normalize(modeId).startsWith('permission-profile:');
}

export interface ModePartition<T extends AcpModeChoice = AcpModeChoice> {
  offered: T[];
  /** The ids among them that are not yet measured; the screen must state this. */
  unverified: string[];
  dropped: number;
}

/** For `current_mode_update`, which carries an id only; an unmeasured id keeps the gate, as in the list. */
export function modeKeepsGate(modeId: string): boolean {
  return partitionModes([{ id: modeId }]).offered.length > 0;
}

export function partitionModes<T extends AcpModeChoice>(
  modes: readonly T[],
): ModePartition<T> {
  const offered: T[] = [];
  const unverified: string[] = [];
  let dropped = 0;
  const listed = Array.isArray(modes) ? modes : [];
  // One id listed twice says nothing sure of either: never measured, and hidden when one of them is.
  const seen = new Set<string>();
  const doubled = new Set<string>();
  const gateRemoving = new Set<string>();
  for (const mode of listed) {
    const key = normalize(mode?.id);
    if (seen.has(key)) doubled.add(key);
    seen.add(key);
    if (isPermissionProfileMode(key) || GATE_REMOVING.has(key) || GATE_REMOVING_KINDS.has(normalize(mode?.metaKind))) gateRemoving.add(key);
  }
  const offeredKeys = new Set<string>();
  for (const mode of listed) {
    const key = normalize(mode?.id);
    if (key.length === 0) {
      dropped += 1;
      continue;
    }
    if (gateRemoving.has(key) || offeredKeys.has(key)) continue;
    offeredKeys.add(key);
    offered.push(mode);
    const kind = normalize(mode?.metaKind);
    // A stated kind is judged too: an unmeasured one makes an otherwise measured id unverified.
    const measured = !doubled.has(key) && VERIFIED_SAFE.has(key) && (kind.length === 0 || VERIFIED_SAFE_KINDS.has(kind));
    if (!measured) unverified.push(mode.id);
  }
  return { offered, unverified, dropped };
}

/** The mode in which each adapter asks before every write, for Atlas to set. */
const ASKING_MODE: Readonly<Record<string, string>> = { ...GATED_SESSION_MODE, 'claude-acp': 'default' };

/** Null for an adapter whose modes were never measured. */
export function askingModeOf(runtimeId: string): string | null {
  return Object.hasOwn(ASKING_MODE, runtimeId) ? (ASKING_MODE[runtimeId] ?? null) : null;
}

/** Adapters recorded to tell a mode change before they answer the call for it, so an answer alone confirms none. */
const TELLS_MODE_CHANGES = new Set(['claude-acp']);

export function tellsModeChanges(runtimeId: string): boolean {
  return TELLS_MODE_CHANGES.has(runtimeId);
}

/**
 * Adapters recorded to ask for the next write of a turn that was running when the mode changed. Codex
 * takes the change and says so, and goes on writing unasked until the turn ends.
 */
const NARROWS_RUNNING_TURN = new Set(['claude-acp']);

export function narrowsRunningTurn(runtimeId: string): boolean {
  return NARROWS_RUNNING_TURN.has(runtimeId);
}
