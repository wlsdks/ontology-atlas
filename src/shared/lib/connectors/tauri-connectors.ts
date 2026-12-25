/**
 * Bridge over `src-tauri/crates/agent-hosting/src/connectors.rs`. Discovery returns names, transports, commands, URLs and
 * env/header key names, never values (a Rust source test pins it). Outside Tauri it returns `null`,
 * so the screen offers the paste path instead of an empty list reading as "nothing registered".
 */
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/**
 * Measured against claude-agent-acp 0.74.0 and codex-acp 1.6.2. A discovered `sse` entry is
 * explained, not offered: attached, it would silently produce no tools.
 */
export const ATTACHABLE_TRANSPORTS = ['stdio', 'http'] as const;
export type AttachableTransport = (typeof ATTACHABLE_TRANSPORTS)[number];

export type DiscoveredTransport = AttachableTransport | 'sse' | 'unknown';

/** Rust `DiscoveredConnector` (serde camelCase). */
export interface DiscoveredConnector {
  /** Which file it came from — matches a `DiscoverySource.id`. */
  source: string;
  name: string;
  transport: DiscoveredTransport;
  command: string | null;
  args: string[];
  url: string | null;
  envKeys: string[];
  headerKeys: string[];
  /** Those of both whose value goes to the keychain. */
  secretKeys: string[];
}

/** Rust `DiscoverySource` — one config file and how reading it went. */
export interface DiscoverySource {
  id: string;
  path: string;
  status: 'read' | 'missing' | 'malformed';
  /** Entries present in the file whose shape the reader did not understand. */
  unreadable: number;
}

export interface ConnectorDiscovery {
  connectors: DiscoveredConnector[];
  sources: DiscoverySource[];
}

/**
 * Three states, because a failed scan is not an empty list: `discover_mcp_connectors` reads config
 * files and can reject, and `[]` would claim nothing is registered.
 */
export type ConnectorDiscoveryState =
  | { status: 'scanning' }
  | { status: 'failed' }
  | { status: 'done'; connectors: DiscoveredConnector[] };

export function isAttachableTransport(
  transport: DiscoveredTransport,
): transport is AttachableTransport {
  return (ATTACHABLE_TRANSPORTS as readonly string[]).includes(transport);
}

/**
 * Read-only. `vaultPath` narrows `~/.claude.json`'s per-project block to the open folder; without
 * it only user-level files are read, so unrelated projects never appear.
 */
export async function discoverMcpConnectors(
  vaultPath: string | null,
): Promise<ConnectorDiscovery | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<ConnectorDiscovery>('discover_mcp_connectors', {
    vaultPath: vaultPath ?? null,
  });
}
