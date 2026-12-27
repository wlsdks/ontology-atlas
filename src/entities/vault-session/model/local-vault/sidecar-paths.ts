import { AGENT_WORK_RECEIPT_FILE } from '@/shared/lib/meaning-transition/agent-work-receipt';
import { VAULT_SIDECAR_DIR } from '@/shared/lib/vault-folder/vault-sidecar';
import { AGENT_ACTIVITY_RELATIVE_PATH } from '../agent-activity-status';

export const MCP_CONFIG_PATH = '.mcp.json';
export const MCP_CONFIG_EXAMPLE_PATH = '.mcp.json.example';
export const CODEX_CONFIG_PATH = '.codex/config.toml';
/** Read by Rust (`ACTIVITY_LOG` in `src-tauri/crates/vault-records`). */
const ACTIVITY_LOG_PATH = `${VAULT_SIDECAR_DIR}/activity.jsonl`;
export const AGENT_WORK_RECEIPT_PATH = `${VAULT_SIDECAR_DIR}/${AGENT_WORK_RECEIPT_FILE}`;
/** Read by Rust (`RECORD_FILE` in `src-tauri/crates/map-analysis-record`). */
const MAP_ANALYSIS_RECORD_PATH = `${VAULT_SIDECAR_DIR}/map-analysis.jsonl`;

/**
 * Every hidden file the open folder's screens read, by the state it fills. A watcher event rereads
 * only the state whose file it names, so a file missing here is not read again until the slow poll.
 * One outside `.ontology-atlas/` also needs a line in `VAULT_AGENT_CONFIG_FILES` (`granted-vault/src/walk.rs`).
 */
export const SIDECAR_PATHS = {
  agentConfigStatus: [MCP_CONFIG_PATH, MCP_CONFIG_EXAMPLE_PATH, CODEX_CONFIG_PATH],
  agentActivityStatus: [AGENT_ACTIVITY_RELATIVE_PATH],
  agentActivityLog: [ACTIVITY_LOG_PATH],
  agentWork: [AGENT_WORK_RECEIPT_PATH],
  mapAnalysisRecord: [MAP_ANALYSIS_RECORD_PATH],
} as const satisfies Record<string, readonly string[]>;

export type VaultSidecar = keyof typeof SIDECAR_PATHS;
export const VAULT_SIDECARS = Object.keys(SIDECAR_PATHS) as VaultSidecar[];

/** The states to read again for these hidden paths; none for a path no screen reads. */
export function sidecarsNamedBy(dotPaths: readonly string[]): VaultSidecar[] {
  const named = new Set(dotPaths);
  return VAULT_SIDECARS.filter((sidecar) => SIDECAR_PATHS[sidecar].some((path) => named.has(path)));
}
