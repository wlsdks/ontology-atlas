import type { AGENT_CLIENTS, AgentClientId } from '@/entities/vault-session';
import { isGuardedRuntime } from '@/features/acp-session';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

export type AgentClient = (typeof AGENT_CLIENTS)[number];

/**
 * The two paths by which an agent reaches the open folder, a chat inside the app and the folder's
 * MCP server in the agent's own terminal, each derived from facts the screen already reads:
 * detection (`detectAcpRuntimes`) and the folder's config files (`agentConfigStatus`). Pure; every
 * function here is O(rows + runtimes).
 *
 * A path state is drawn by shape, so it reads without colour: `open` filled, `ready` a ring (one
 * press away), `install` a dashed ring (something to install or wait for first), `none` a bar.
 */
export type PathState = 'open' | 'ready' | 'install' | 'none';

export type ChatReason =
  | 'ready'
  | 'loginUnconfirmed'
  | 'noInAppChat'
  | 'noAcp'
  | 'signIn'
  | 'checking'
  | 'cantDetect'
  | 'install'
  | 'needsNode'
  | 'needsUv';

export type ChatAction = 'chat' | 'signIn' | 'signInGuide' | 'install' | 'installGuide' | 'nodeGuide' | 'uvGuide';

export interface ChatLane {
  state: PathState;
  reason: ChatReason;
  action: ChatAction | null;
}

export type McpReason = 'connected' | 'missing' | 'unread' | 'invalid' | 'noFolder' | 'noServer' | 'checking' | 'notOffered';

export type McpAction = 'connect' | 'copyFix';

export interface McpLane {
  state: PathState;
  reason: McpReason;
  action: McpAction | null;
  /** The config file the agent reads, relative to the folder; null where none is offered. */
  path: string | null;
}

export type Wire = 'solid' | 'dashed' | null;

/** What detection says about one agent, reduced to what the chat lane needs. */
export interface RuntimeFacts {
  id: string;
  state: AcpRuntimeStatus['state'];
  isolated: boolean;
  installable: boolean;
  website: string | null;
  launchKind: AcpRuntimeStatus['launchKind'];
}

/** What the folder says about one agent's MCP config. */
export interface McpFacts {
  path: string;
  /** `null` where Atlas never reads the file back (Cursor's, Antigravity's). */
  file: 'missing' | 'invalid' | 'ready' | null;
  /** A write from this screen succeeded, so a file Atlas does not read back is known to hold the entry. */
  wroteHere: boolean;
  folderOpen: boolean;
  server: 'pending' | 'ready' | 'missing';
}

/** Mirrors `SIGNS_IN_FOR_A_FOLDER` in `src-tauri/src/acp/doctor.rs`: its check offers a sign-in. */
const SIGNS_IN_FROM_THE_APP = new Set(['claude-acp']);

/**
 * The in-app chat lane. Only a guarded runtime (`isGuardedRuntime`, the one criterion the chat
 * itself applies) opens a chat, so a runtime that is installed but unguarded is drawn as "not
 * offered", never as connected. `login-unknown` reads as checking until the sign-in probe answers;
 * after it, a guarded runtime is one press away, since the chat may still open.
 */
export function chatLaneOf(runtime: RuntimeFacts | null, loginChecked: boolean): ChatLane {
  if (!runtime) return { state: 'none', reason: 'noAcp', action: null };
  const guarded = isGuardedRuntime(runtime.id, runtime.isolated);
  const guide = runtime.website ? 'installGuide' : null;
  switch (runtime.state) {
    case 'ready':
      return guarded
        ? { state: 'open', reason: 'ready', action: 'chat' }
        : { state: 'none', reason: 'noInAppChat', action: null };
    case 'login-unknown':
      if (!loginChecked) return { state: 'install', reason: 'checking', action: null };
      return guarded
        ? { state: 'ready', reason: 'loginUnconfirmed', action: 'chat' }
        : { state: 'none', reason: 'noInAppChat', action: null };
    case 'login-needed':
      if (!guarded) return { state: 'none', reason: 'noInAppChat', action: null };
      return {
        state: 'ready',
        reason: 'signIn',
        action: SIGNS_IN_FROM_THE_APP.has(runtime.id) ? 'signIn' : runtime.website ? 'signInGuide' : null,
      };
    case 'cli-unknown':
      return { state: 'install', reason: 'cantDetect', action: guide };
    case 'cli-missing':
    case 'binary-missing':
      return {
        state: 'install',
        reason: 'install',
        /* The app installs only what it can show a pinned command for, and never a guarded runtime's CLI. */
        action: !guarded && runtime.installable && runtime.state === 'cli-missing' ? 'install' : guide,
      };
    case 'node-missing':
      return { state: 'install', reason: 'needsNode', action: 'nodeGuide' };
    case 'uvx-missing':
      return { state: 'install', reason: 'needsUv', action: 'uvGuide' };
  }
}

/**
 * The MCP lane: filled once the folder's config for this agent holds the entry, a ring while one
 * press writes it. Without a folder or a runnable server no config can be written, so the lane is
 * not offered rather than one press away.
 */
export function mcpLaneOf(facts: McpFacts | null): McpLane {
  if (!facts) return { state: 'none', reason: 'notOffered', action: null, path: null };
  const { path } = facts;
  if (!facts.folderOpen) return { state: 'none', reason: 'noFolder', action: null, path };
  if (facts.server === 'pending') return { state: 'install', reason: 'checking', action: null, path };
  if (facts.server === 'missing') return { state: 'none', reason: 'noServer', action: null, path };
  if (facts.wroteHere || facts.file === 'ready') return { state: 'open', reason: 'connected', action: null, path };
  if (facts.file === 'invalid') return { state: 'ready', reason: 'invalid', action: 'copyFix', path };
  return { state: 'ready', reason: facts.file === 'missing' ? 'missing' : 'unread', action: 'connect', path };
}

/** Solid when either path is open now, dashed when one is a press away, none when both wait on an install. */
export function wireOf(chat: PathState, mcp: PathState): Wire {
  if (chat === 'open' || mcp === 'open') return 'solid';
  if (chat === 'ready' || mcp === 'ready') return 'dashed';
  return null;
}

export interface PathStates {
  chat: ChatLane;
  mcp: McpLane;
  wire: Wire;
}

/** The whole state table for one agent: both lanes and the wire they imply. */
export function pathStateOf(runtime: RuntimeFacts | null, connection: McpFacts | null, loginChecked = true): PathStates {
  const chat = chatLaneOf(runtime, loginChecked);
  const mcp = mcpLaneOf(connection);
  return { chat, mcp, wire: wireOf(chat.state, mcp.state) };
}

/** The registry id of each MCP config target's ACP adapter: one product, one row. */
export const RUNTIME_OF_CLIENT: Readonly<Record<AgentClientId, string>> = {
  'claude-code': 'claude-acp',
  codex: 'codex-acp',
  cursor: 'cursor',
  antigravity: 'antigravity-acp',
};

const CHECKING: ChatLane = { state: 'install', reason: 'checking', action: null };

/** Present on this computer: launchable, or launchable after a sign-in. */
function isDetected(runtime: AcpRuntimeStatus): boolean {
  return runtime.state === 'ready' || runtime.state === 'login-needed' || runtime.state === 'login-unknown';
}

export interface AgentRow extends PathStates {
  /** The client id for an MCP target, else the runtime id. */
  id: string;
  label: string;
  runtime: AcpRuntimeStatus | null;
  client: AgentClient | null;
}

/**
 * One row per agent that can reach this folder: every MCP config target, in `AGENT_CLIENTS`
 * order, then every other agent detected on this computer, in registry order. Claude Agent (ACP)
 * and Claude Code (MCP) are one product and one row, named by the product.
 */
export function buildAgentRows({
  runtimes,
  clients,
  mcpFactsOf,
  loginChecked,
}: {
  /** `null` until detection first answers: every chat lane is then still being checked. */
  runtimes: readonly AcpRuntimeStatus[] | null;
  clients: readonly AgentClient[];
  mcpFactsOf: (client: AgentClient) => McpFacts;
  loginChecked: boolean;
}): AgentRow[] {
  const byId = new Map((runtimes ?? []).map((runtime) => [runtime.id, runtime]));
  const rows: AgentRow[] = clients.map((client) => {
    const runtime = byId.get(RUNTIME_OF_CLIENT[client.id]) ?? null;
    const paths = pathStateOf(runtime, mcpFactsOf(client), loginChecked);
    if (runtimes === null) paths.chat = CHECKING;
    return { id: client.id, label: client.name, runtime, client, ...paths, wire: wireOf(paths.chat.state, paths.mcp.state) };
  });
  const claimed = new Set(clients.map((client) => RUNTIME_OF_CLIENT[client.id]));
  for (const runtime of runtimes ?? []) {
    if (claimed.has(runtime.id) || !isDetected(runtime)) continue;
    rows.push({ id: runtime.id, label: runtime.label, runtime, client: null, ...pathStateOf(runtime, null, loginChecked) });
  }
  return rows;
}

/** Rows with a solid wire: the agents that reach the folder now. */
export function reachCount(rows: readonly Pick<AgentRow, 'wire'>[]): number {
  return rows.filter((row) => row.wire === 'solid').length;
}

/**
 * The screen's one primary press: the first chat that opens now, else the first config one press
 * writes; null when neither exists, so nothing is promoted that does not move the person forward.
 */
export function primaryActionOf(rows: readonly AgentRow[]): { rowId: string; lane: 'chat' | 'mcp' } | null {
  const chat = rows.find((row) => row.chat.state === 'open' && row.chat.action === 'chat');
  if (chat) return { rowId: chat.id, lane: 'chat' };
  const mcp = rows.find((row) => row.mcp.action === 'connect');
  return mcp ? { rowId: mcp.id, lane: 'mcp' } : null;
}

export type RowLine = 'chatHere' | 'mcpOnly' | 'signInFirst' | 'found' | 'notFound' | 'cantRun';

/** The row's one short line: what this agent is on this computer, in words the lanes do not repeat. */
export function rowLineOf(chat: ChatReason): RowLine {
  switch (chat) {
    case 'ready':
    case 'loginUnconfirmed':
      return 'chatHere';
    case 'noInAppChat':
    case 'noAcp':
      return 'mcpOnly';
    case 'signIn':
      return 'signInFirst';
    case 'checking':
      return 'found';
    case 'cantDetect':
    case 'install':
      return 'notFound';
    case 'needsNode':
    case 'needsUv':
      return 'cantRun';
  }
}

/**
 * The agents people ask for by name, in this order, first on the shelf so a known name is never
 * buried among forty. Data, not a ranking of quality.
 */
const FEATURED_RUNTIME_IDS = [
  'gemini',
  'github-copilot-cli',
  'grok-build',
  'muse-code',
  'cursor',
  'qwen-code',
  'opencode',
  'goose',
  'amp-acp',
  'kimi',
];

/**
 * Every registry agent without a row, featured first and then in registry order. `featured`
 * counts the leading entries a narrow window shows before "Show all".
 */
export function shelfOf(
  runtimes: readonly AcpRuntimeStatus[],
  rows: readonly Pick<AgentRow, 'runtime'>[],
): { agents: AcpRuntimeStatus[]; featured: number } {
  const onBoard = new Set(rows.flatMap((row) => (row.runtime ? [row.runtime.id] : [])));
  const rest = runtimes.filter((runtime) => !onBoard.has(runtime.id));
  const featured = FEATURED_RUNTIME_IDS.flatMap((id) => rest.filter((runtime) => runtime.id === id));
  const featuredIds = new Set(featured.map((runtime) => runtime.id));
  return { agents: [...featured, ...rest.filter((runtime) => !featuredIds.has(runtime.id))], featured: featured.length };
}

/** Name, description or id, case-insensitive: people remember one or the other. */
export function matchesShelfQuery(runtime: Pick<AcpRuntimeStatus, 'id' | 'label' | 'description'>, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return `${runtime.label} ${runtime.description} ${runtime.id}`.toLowerCase().includes(needle);
}
