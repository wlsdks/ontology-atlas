import type { AGENT_CLIENTS, AgentClientId } from '@/entities/vault-session';
import { isGuardedRuntime, projectRootForVault } from '@/features/acp-session';
import { SETS_UP_IN_APP } from '@/features/agent-setup';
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
  | 'noInAppChatYet'
  | 'noAcp'
  | 'signIn'
  | 'detecting'
  | 'checking'
  | 'cantDetect'
  | 'install'
  | 'needsNode'
  | 'needsUv';

/**
 * `check` runs the agent's connection check, whose plan installs what the app owns (Node.js, hash-checked).
 * `setUp` hands the lane to the setup card, which installs and signs in an agent from nothing.
 */
export type ChatAction = 'chat' | 'signInGuide' | 'install' | 'installGuide' | 'check' | 'setUp';

export interface ChatLane {
  state: PathState;
  reason: ChatReason;
  action: ChatAction | null;
}

export type McpReason =
  | 'connected'
  | 'written'
  | 'missing'
  | 'byHand'
  | 'byCommand'
  | 'invalid'
  | 'different'
  | 'noEntry'
  | 'noFolder'
  | 'noServer'
  | 'checking'
  | 'notOffered';

export type McpAction = 'connect' | 'copyFix' | 'copyConfig' | 'copyCommand';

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

/** What the folder says about one agent's MCP config, and whether that agent is on this computer. */
export interface McpFacts {
  path: string;
  /**
   * Whether Atlas writes this file and reads it back (`.mcp.json`, `.codex/config.toml`). The other
   * targets are handed over as a config to paste, since nothing on disk can prove they hold it.
   */
  writable: boolean;
  /**
   * The folder is the map of the code project around it, whose agents start at the project and read
   * no file here: the agent is connected by a command it keeps in its own settings, which Atlas
   * cannot read back.
   */
  byCommand?: boolean;
  /** The file as read back from disk; `null` until the folder's config status is read. */
  file: 'missing' | 'invalid' | 'different' | 'noEntry' | 'ready' | null;
  /** The agent itself was detected: a file holding the entry reaches nobody while it is absent. */
  agentPresent: boolean;
  folderOpen: boolean;
  server: 'pending' | 'ready' | 'missing';
}

/**
 * The in-app chat lane. Only a guarded runtime (`isGuardedRuntime`, the one criterion the chat
 * itself applies) opens a chat, so a runtime that is installed but unguarded is drawn as "not
 * offered", never as connected; `mcpOffered` says whether that lane may point at MCP instead.
 * `login-unknown` reads as checking until the sign-in probe answers; after it, a guarded runtime is
 * one press away, since the chat may still open. An agent Atlas sets up from nothing
 * (`SETS_UP_IN_APP`) goes to the setup card when its program, Node.js or sign-in is missing; any
 * other guarded runtime missing Node.js or uv goes to its connection check.
 */
export function chatLaneOf(runtime: RuntimeFacts | null, loginChecked: boolean, mcpOffered = true): ChatLane {
  if (!runtime) return { state: 'none', reason: 'noAcp', action: null };
  const guarded = isGuardedRuntime(runtime.id, runtime.isolated);
  const notOffered: ChatLane = { state: 'none', reason: mcpOffered ? 'noInAppChat' : 'noInAppChatYet', action: null };
  const guide = runtime.website ? 'installGuide' : null;
  const setsUp = guarded && SETS_UP_IN_APP.has(runtime.id);
  switch (runtime.state) {
    case 'ready':
      return guarded ? { state: 'open', reason: 'ready', action: 'chat' } : notOffered;
    case 'login-unknown':
      if (!loginChecked) return { state: 'install', reason: 'checking', action: null };
      return guarded ? { state: 'ready', reason: 'loginUnconfirmed', action: 'chat' } : notOffered;
    case 'login-needed':
      if (!guarded) return notOffered;
      return { state: 'ready', reason: 'signIn', action: setsUp ? 'setUp' : runtime.website ? 'signInGuide' : null };
    case 'cli-unknown':
      return { state: 'install', reason: 'cantDetect', action: guide };
    case 'cli-missing':
    case 'binary-missing':
      if (setsUp && runtime.state === 'cli-missing') return { state: 'install', reason: 'install', action: 'setUp' };
      return {
        state: 'install',
        reason: 'install',
        /*
         * The app installs only a CLI it can show a pinned command for (decision 88). A guarded
         * runtime's CLI comes through the setup card, which also signs it in; one whose sign-in stays
         * in the terminal gets its guide, so no press here ends on a step the app cannot finish.
         */
        action: !guarded && runtime.installable && runtime.state === 'cli-missing' ? 'install' : guide,
      };
    case 'node-missing':
      if (!guarded) return notOffered;
      return { state: 'install', reason: 'needsNode', action: setsUp ? 'setUp' : 'check' };
    case 'uvx-missing':
      return guarded ? { state: 'install', reason: 'needsUv', action: 'check' } : notOffered;
  }
}

/**
 * The MCP lane. Filled only when the file read back from disk holds the entry and the agent is on
 * this computer; a file written for an agent that is absent is a ring, written but reaching nobody.
 * Without a folder or a runnable server no config can be written, so the lane is not offered.
 */
export function mcpLaneOf(facts: McpFacts | null): McpLane {
  if (!facts) return { state: 'none', reason: 'notOffered', action: null, path: null };
  const { path } = facts;
  if (!facts.folderOpen) return { state: 'none', reason: 'noFolder', action: null, path };
  if (facts.server === 'pending') return { state: 'install', reason: 'checking', action: null, path };
  if (facts.server === 'missing') return { state: 'none', reason: 'noServer', action: null, path };
  if (facts.byCommand) return { state: 'ready', reason: 'byCommand', action: 'copyCommand', path: null };
  if (!facts.writable) return { state: 'ready', reason: 'byHand', action: 'copyConfig', path };
  if (facts.file === null) return { state: 'install', reason: 'checking', action: null, path };
  if (facts.file === 'invalid') return { state: 'ready', reason: 'invalid', action: 'copyFix', path };
  if (facts.file === 'different') return { state: 'ready', reason: 'different', action: 'copyConfig', path };
  if (facts.file === 'noEntry') return { state: 'ready', reason: 'noEntry', action: 'copyConfig', path };
  if (facts.file === 'missing') return { state: 'ready', reason: 'missing', action: 'connect', path };
  return facts.agentPresent
    ? { state: 'open', reason: 'connected', action: null, path }
    : { state: 'ready', reason: 'written', action: null, path };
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
  const chat = chatLaneOf(runtime, loginChecked, connection !== null);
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

const DETECTING: ChatLane = { state: 'install', reason: 'detecting', action: null };

/** Present on this computer: launchable, or launchable after a sign-in. */
function isDetected(runtime: AcpRuntimeStatus | undefined): boolean {
  return runtime?.state === 'ready' || runtime?.state === 'login-needed' || runtime?.state === 'login-unknown';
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
  /** `null` until detection first answers: every chat lane is then still being detected. */
  runtimes: readonly AcpRuntimeStatus[] | null;
  clients: readonly AgentClient[];
  /** The folder's facts for one client; `agentPresent` is filled in here from detection. */
  mcpFactsOf: (client: AgentClient) => Omit<McpFacts, 'agentPresent'>;
  loginChecked: boolean;
}): AgentRow[] {
  const byId = new Map((runtimes ?? []).map((runtime) => [runtime.id, runtime]));
  const rows: AgentRow[] = clients.map((client) => {
    const runtime = byId.get(RUNTIME_OF_CLIENT[client.id]) ?? null;
    const facts: McpFacts = { ...mcpFactsOf(client), agentPresent: isDetected(runtime ?? undefined) };
    const paths = pathStateOf(runtime, facts, loginChecked);
    if (runtimes === null) paths.chat = DETECTING;
    return { id: client.id, label: client.name, runtime, client, ...paths, wire: wireOf(paths.chat.state, paths.mcp.state) };
  });
  const claimed = new Set(clients.map((client) => RUNTIME_OF_CLIENT[client.id]));
  for (const runtime of runtimes ?? []) {
    if (claimed.has(runtime.id) || !isDetected(runtime)) continue;
    rows.push({ id: runtime.id, label: runtime.label, runtime, client: null, ...pathStateOf(runtime, null, loginChecked) });
  }
  return rows;
}

/**
 * The agents people ask for by name, in this order, first on the shelf so a known name is never
 * buried among forty. Data, not a ranking of quality.
 */
export const FEATURED_RUNTIME_IDS: readonly string[] = [
  'gemini',
  'github-copilot-cli',
  'grok-build',
  'muse-code',
  'cursor',
  'qwen-code',
  'opencode',
  'goose',
  'amp-acp',
  'kimi-code',
];

/**
 * The agents whose name or id holds what was typed, whatever its case. Only when none does is the maker's
 * line read, so that a maker's name finds its agent; read always, "co" would find every "coding agent".
 */
export function matchingAgents<Agent extends { label: string; runtime: Pick<AcpRuntimeStatus, 'id' | 'label' | 'description'> }>(agents: readonly Agent[], query: string): Agent[] {
  const needle = query.trim().toLowerCase();
  const holding = (textOf: (agent: Agent) => string) => agents.filter((agent) => textOf(agent).toLowerCase().includes(needle));
  const named = holding(({ label, runtime }) => `${label} ${runtime.label} ${runtime.id}`);
  return named.length > 0 ? named : holding(({ runtime }) => runtime.description);
}

/**
 * Whether the map lies as Atlas places one, `<project>/atlas`: its agents start in the project and
 * never read a config file in the map's own folder, so a command connects them. Judged by the
 * folder's name, which is enough to offer the command and never to name a project in it: for a map
 * at `~/atlas` that would be the home folder (`openedProjectOf` is the app's answer). The command is
 * written for a POSIX shell, so a Windows path keeps the files.
 */
export function isConnectedByCommand(vaultPath: string | null | undefined): boolean {
  return !!vaultPath?.startsWith('/') && projectRootForVault(vaultPath) !== null;
}
