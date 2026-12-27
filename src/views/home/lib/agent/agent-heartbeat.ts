/**
 * Registers the in-app agent's runtime name in the vault so `created_by` reads `agent:<name>`,
 * not `agent:unknown`. Choosing the runtime is the person's deliberate registration; the field is
 * permanent, so no automatic guess. Written when a turn starts and cleared when it ends, so the
 * rail's "agent working" light never claims an idle session. `focus.ontologySlug` is set only when
 * a tool input matches a vault slug; otherwise it stays null.
 */

import type { TalkTurnActivity } from "@/features/agent-talk";
import { removeAppRecord, writeAppRecord } from "@/shared/lib/vault-folder/checked-save";
import { isNotFoundError } from "@/shared/lib/vault-folder/not-found";
import { openVaultSidecar } from "@/shared/lib/vault-folder/vault-sidecar";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

/** The file as the page writes it. Rust reads it back (`src-tauri/crates/vault-records/src/heartbeat.rs`), and the MCP server the agent's name and the press. */
interface WrittenHeartbeat {
  /** The turn is this app's own, so none of it goes on once the app has closed. */
  byAtlas: true;
  agent: string;
  state: TalkTurnActivity["state"];
  focus: { summary: string | null; ontologySlug: string | null; files: string[] };
  plan: string[];
  evidence: { mcp: string[]; source: string[]; codegraph: string[]; verification: string[] };
  updatedAt: string;
  /** While a press maps the rest of the code: its id, which the MCP server records each write under, and until when it holds. */
  mapAnalysis?: { id: string; until: string };
}

const AGENT_HEARTBEAT_VAULT_FILE = "agent-activity.json";

/**
 * How long a press's id holds after the heartbeat that names it: past the run's ten silent
 * minutes, so a quiet request still counts, and short enough that a crash leaves no lasting claim.
 */
export const PRESS_ANALYSIS_HOLD_MS = 15 * 60_000;

/**
 * `mapAnalysisId` names the press a request belongs to; the MCP server reads it from this file
 * and records the request's writes as that one analysis.
 */
export function buildAgentTurnHeartbeat({
  agent,
  at,
  activity,
  mapAnalysisId = null,
}: {
  agent: string;
  at: Date;
  activity: TalkTurnActivity;
  mapAnalysisId?: string | null;
}): WrittenHeartbeat {
  return {
    ...(mapAnalysisId ? { mapAnalysis: { id: mapAnalysisId, until: new Date(at.getTime() + PRESS_ANALYSIS_HOLD_MS).toISOString() } } : {}),
    byAtlas: true,
    agent,
    state: activity.state,
    focus: {
      summary: activity.summary,
      ontologySlug: activity.ontologySlug,
      files: [],
    },
    plan: [],
    evidence: {
      mcp: activity.toolName ? [activity.toolName] : [],
      source: [],
      codegraph: [],
      verification: [],
    },
    updatedAt: at.toISOString(),
  };
}

/**
 * The runtime id verbatim, so the recorded name matches the tool picked on screen; a malformed id
 * registers nothing.
 */
export function agentHeartbeatAgentName(runtimeId: unknown): string | null {
  if (typeof runtimeId !== "string") return null;
  const trimmed = runtimeId.trim();
  if (trimmed.length === 0 || trimmed.length > 100) return null;
  return /^[a-z0-9][a-z0-9._-]*$/i.test(trimmed) ? trimmed : null;
}

export interface AgentHeartbeatStore {
  write(heartbeat: WrittenHeartbeat): Promise<void>;
  clear(): Promise<void>;
}

export function createVaultAgentHeartbeatStore(
  handle: FileSystemDirectoryHandle,
): AgentHeartbeatStore {
  const dir = (create: boolean) => openVaultSidecar(handle, { create });
  // Serializes writes so a stage update and the end-of-turn clear cannot overtake each other.
  let tail: Promise<void> = Promise.resolve();
  const enqueue = (operation: () => Promise<void>): Promise<void> => {
    const next = tail.then(operation, operation);
    tail = next;
    return next;
  };
  return {
    write(heartbeat) {
      return enqueue(async () => {
        await writeAppRecord(await dir(true), AGENT_HEARTBEAT_VAULT_FILE, `${JSON.stringify(heartbeat, null, 2)}\n`);
      });
    },
    clear() {
      return enqueue(async () => {
        try {
          await removeAppRecord(await dir(false), AGENT_HEARTBEAT_VAULT_FILE);
        } catch (error) {
          if (isNotFoundError(error)) return;
          // A heartbeat left behind goes stale by its own clock; the log keeps why it stayed.
          reportWebviewError("unhandledrejection", error);
        }
      });
    },
  };
}
