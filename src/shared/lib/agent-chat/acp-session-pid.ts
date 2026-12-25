/**
 * The agent program's pid in the id `acp_start` answers, `acp-<counter>-<pid>`
 * (`src-tauri/crates/agent-hosting/src/acp/session.rs`): the pid Work status lists the session under.
 */
export function acpSessionPid(acpSessionId: string): number | null {
  const match = /^acp-\d+-(\d+)$/.exec(acpSessionId);
  return match ? Number(match[1]) : null;
}
