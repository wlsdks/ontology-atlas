import {
  buildCodexConfigToml,
  buildMcpConfigJson,
  buildVaultMcpConfigJson,
} from '../../lib/agent-mcp-config';
import { lacksAtlasEntry, withoutAtlasEntry } from '../../lib/mcp-json-entry';
import { createFile, createFileUnlessThere, removeFile, replaceFile } from '@/shared/lib/vault-folder/checked-save';
import { readTauriVaultTextTail } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { folderNameOnDisk, getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import {
  ABSENT_MAP_ANALYSIS_RECORD,
  nativeMapAnalysisRecord,
  type MapAnalysis,
  type MapAnalysisRecordState,
} from '@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record';
import {
  ABSENT_AGENT_ACTIVITY_LOG,
  parseAgentActivityLog,
  type AgentActivityLogRead,
} from '@/shared/lib/agent-activity/agent-activity-log';
import {
  parseAcpWorkReceipts,
  type AcpWorkReceipt,
} from '@/shared/lib/meaning-transition/acp-work-receipt';
import { bundledServerLaunch, inspectMcpServerLaunch, type McpServerLaunch } from '@/shared/config';
import { readBundledMcpServer } from '@/shared/lib/desktop-shell/tauri-bundled-mcp-server';
import {
  AGENT_ACTIVITY_RELATIVE_PATH,
  parseAgentActivityStatus,
  type AgentActivityStatus,
} from '../agent-activity-status';
import {
  ACP_WORK_RECEIPT_PATH,
  ACTIVITY_LOG_PATH,
  CODEX_CONFIG_PATH,
  MCP_CONFIG_EXAMPLE_PATH,
  MCP_CONFIG_PATH,
  VAULT_SIDECARS,
  type VaultSidecar,
} from './sidecar-paths';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { endLastingFailure, reportLastingFailure } from '@/shared/lib/failures/report-webview-error';

export interface AgentConfigStatus {
  mcpJson: boolean;
  codexConfig: boolean;
  mcpExample: boolean;
  mcpJsonValid?: boolean;
  /** `.mcp.json` reads as a config and names no entry for this folder: not one that cannot be read. */
  mcpJsonLacksEntry?: boolean;
  codexConfigValid?: boolean;
  mcpExampleValid?: boolean;
  /** The command string `.codex/config.toml` registered, verbatim, so a stale path is not skipped. */
  codexRegisteredCommand?: string | null;
}

async function readTextFileIfPresent(
  handle: FileSystemDirectoryHandle,
  path: string,
): Promise<string | null> {
  try {
    const folders = path.split('/');
    const fileName = folders.pop()!;
    let directory = handle;
    for (const folder of folders) directory = await directory.getDirectoryHandle(folder);
    const file = await (await directory.getFileHandle(fileName)).getFile();
    return await file.text();
  } catch {
    return null;
  }
}

export function looksLikeOmotMcpJson(
  raw: string | null,
  options: { expectedVault?: string } = {},
): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as {
      mcpServers?: Record<string, { command?: unknown; args?: unknown; env?: unknown }>;
    };
    const server = parsed.mcpServers?.['ontology-atlas'];
    if (!server || typeof server.command !== 'string') return false;
    const env =
      server.env && typeof server.env === 'object'
        ? (server.env as Record<string, unknown>)
        : {};
    return (
      inspectMcpServerLaunch(server.command, server.args).valid &&
      typeof env.OATLAS_VAULT === 'string' &&
      env.OATLAS_VAULT.trim().length > 0 &&
      (options.expectedVault === undefined ||
        env.OATLAS_VAULT.trim() === options.expectedVault)
    );
  } catch {
    return false;
  }
}

function configTomlSection(raw: string, name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = raw.match(new RegExp(`^\\[${escaped}\\]\\s*$`, 'm'));
  if (!match || match.index === undefined) return null;
  const rest = raw.slice(match.index + match[0].length);
  const next = rest.search(/^\[[^\]]+\]\s*$/m);
  return next === -1 ? rest : rest.slice(0, next);
}

function configTomlString(section: string | null, key: string): string | null {
  if (!section) return null;
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = section.match(new RegExp(`^\\s*${escaped}\\s*=\\s*("(?:\\\\.|[^"\\\\])*")\\s*$`, 'm'));
  if (!match) return null;
  try {
    const value = JSON.parse(match[1]) as unknown;
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

function configTomlStringArray(section: string | null, key: string): string[] | null {
  if (!section) return null;
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = section.match(new RegExp(`^\\s*${escaped}\\s*=\\s*(\\[[^\\n]*\\])\\s*$`, 'm'));
  if (!match) return null;
  try {
    const value = JSON.parse(match[1]) as unknown;
    return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
      ? value
      : null;
  } catch {
    return null;
  }
}

export function readOmotCodexCommand(raw: string | null): string | null {
  if (!raw) return null;
  return configTomlString(configTomlSection(raw, 'mcp_servers.ontology-atlas'), 'command');
}

export function looksLikeOmotCodexToml(
  raw: string | null,
  options: { expectedVault?: string } = {},
): boolean {
  if (!raw) return false;
  const serverSection = configTomlSection(raw, 'mcp_servers.ontology-atlas');
  const envSection = configTomlSection(raw, 'mcp_servers.ontology-atlas.env');
  const command = configTomlString(serverSection, 'command');
  const args = configTomlStringArray(serverSection, 'args');
  const vault = configTomlString(envSection, 'OATLAS_VAULT');
  return (
    inspectMcpServerLaunch(command, args).valid &&
    typeof vault === 'string' &&
    vault.trim().length > 0 &&
    (options.expectedVault === undefined ||
      vault.trim() === options.expectedVault)
  );
}

async function readAgentConfigStatus(
  handle: FileSystemDirectoryHandle,
): Promise<AgentConfigStatus> {
  const mcpJsonText = await readTextFileIfPresent(handle, MCP_CONFIG_PATH);
  const mcpExampleText = await readTextFileIfPresent(handle, MCP_CONFIG_EXAMPLE_PATH);
  const codexConfigText = await readTextFileIfPresent(handle, CODEX_CONFIG_PATH);
  return {
    mcpJson: mcpJsonText !== null,
    codexConfig: codexConfigText !== null,
    mcpExample: mcpExampleText !== null,
    mcpJsonValid: looksLikeOmotMcpJson(mcpJsonText, { expectedVault: '.' }),
    mcpJsonLacksEntry: lacksAtlasEntry(mcpJsonText),
    codexConfigValid: looksLikeOmotCodexToml(codexConfigText, { expectedVault: '.' }),
    codexRegisteredCommand: readOmotCodexCommand(codexConfigText),
    mcpExampleValid: looksLikeOmotMcpJson(mcpExampleText),
  };
}

async function readAgentActivityStatus(
  handle: FileSystemDirectoryHandle,
): Promise<AgentActivityStatus> {
  return parseAgentActivityStatus(await readTextFileIfPresent(handle, AGENT_ACTIVITY_RELATIVE_PATH));
}

/**
 * Blanks the volatile age fields (`ageMs`, `refreshRequest.previousAgeMs`) before a no-change
 * compare. `stale` still participates; nothing on screen reads `ageMs` directly.
 */
export function comparableAgentActivityStatus(status: AgentActivityStatus): AgentActivityStatus {
  if (status.ageMs === null && status.refreshRequest.previousAgeMs === null) return status;
  return {
    ...status,
    ageMs: null,
    refreshRequest: { ...status.refreshRequest, previousAgeMs: null },
  };
}

/** Leaves out the time the record was read at, which a reread of the same lines changes. */
export function comparableMapAnalysisRecord(record: MapAnalysisRecordState): MapAnalysisRecordState | MapAnalysis[] {
  return record.kind === 'read' ? record.analyses : record;
}

/**
 * Are two sidecar states effectively the same? Structural, because the nested objects are
 * rebuilt on every parse; stops each poll tick from re-rendering the app.
 */
export function structurallyEqualStatus(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => structurallyEqualStatus(left[key], right[key]));
}

export interface VaultSidecarStatuses {
  agentConfigStatus: AgentConfigStatus;
  agentActivityStatus: AgentActivityStatus;
  agentActivityLog: AgentActivityLogRead;
  acpWorkReceipts: AcpWorkReceipt[];
  mapAnalysisRecord: MapAnalysisRecordState;
}

const SIDECAR_READERS: {
  [Sidecar in VaultSidecar]: (handle: FileSystemDirectoryHandle) => Promise<VaultSidecarStatuses[Sidecar]>;
} = {
  agentConfigStatus: readAgentConfigStatus,
  agentActivityStatus: readAgentActivityStatus,
  agentActivityLog: readAgentActivityLog,
  acpWorkReceipts: readAcpWorkReceipts,
  mapAnalysisRecord: readMapAnalysisRecord,
};

/** Reads the named states and no other file; only the fixed paths of `SIDECAR_PATHS` are opened. */
export async function readVaultSidecars(
  handle: FileSystemDirectoryHandle,
  sidecars: readonly VaultSidecar[],
): Promise<Partial<VaultSidecarStatuses>> {
  const read = await Promise.all(sidecars.map(async (sidecar) => [sidecar, await SIDECAR_READERS[sidecar](handle)]));
  return Object.fromEntries(read) as Partial<VaultSidecarStatuses>;
}

export async function readVaultSidecarStatuses(handle: FileSystemDirectoryHandle): Promise<VaultSidecarStatuses> {
  return (await readVaultSidecars(handle, VAULT_SIDECARS)) as VaultSidecarStatuses;
}

const ACTIVITY_LOG_SHOWN_ENTRIES = 50;

/**
 * The log's last entries. A folder no agent has written to has no log, which is `absent`; any other
 * failed read is `unreadable`, so the inbox says it could not read rather than "nothing on record".
 * The folder still opens either way.
 */
export async function readAgentActivityLog(handle: FileSystemDirectoryHandle): Promise<AgentActivityLogRead> {
  const rootPath = getTauriVaultRootPath(handle);
  if (!rootPath) return ABSENT_AGENT_ACTIVITY_LOG;
  const subject = `activity-log:${rootPath}`;
  let raw: string | null;
  try {
    raw = await readTauriVaultTextTail(rootPath, ACTIVITY_LOG_PATH, ACTIVITY_LOG_SHOWN_ENTRIES);
  } catch (error) {
    if (failureCodeOf(error) !== 'target-missing') {
      reportLastingFailure(subject, error);
      return { kind: 'unreadable' };
    }
    raw = null;
  }
  endLastingFailure(subject);
  if (raw === null) return ABSENT_AGENT_ACTIVITY_LOG;
  return { kind: 'read', entries: parseAgentActivityLog(raw, { limit: ACTIVITY_LOG_SHOWN_ENTRIES }) };
}

/**
 * The map analysis record, read only by the app (the MCP server writes it): Rust reads its one
 * fixed file under the folder's root and returns the analyses parsed. A folder without a root path
 * has no record to read.
 */
async function readMapAnalysisRecord(handle: FileSystemDirectoryHandle): Promise<MapAnalysisRecordState> {
  const rootPath = getTauriVaultRootPath(handle);
  if (!rootPath) return ABSENT_MAP_ANALYSIS_RECORD;
  try {
    return (await nativeMapAnalysisRecord(rootPath)) ?? ABSENT_MAP_ANALYSIS_RECORD;
  } catch {
    return { kind: 'unreadable' };
  }
}

async function readAcpWorkReceipts(handle: FileSystemDirectoryHandle): Promise<AcpWorkReceipt[]> {
  const raw = await readTextFileIfPresent(handle, ACP_WORK_RECEIPT_PATH);
  return raw ? parseAcpWorkReceipts(raw) : [];
}

async function writeRootFileIfMissing(
  handle: FileSystemDirectoryHandle,
  fileName: string,
  content: string,
): Promise<'created' | 'skipped'> {
  return (await createFileUnlessThere(handle, fileName, content)) ? 'created' : 'skipped';
}

/**
 * Locates the bundled MCP server and builds its launch contract. Null when not found, and then
 * no config is written: a config that will not connect is worse than none.
 */
export async function resolveBundledLaunch(): Promise<McpServerLaunch | null> {
  try {
    const bundled = await readBundledMcpServer();
    return bundled.available && bundled.path ? bundledServerLaunch(bundled.path) : null;
  } catch {
    return null;
  }
}

/**
 * Writes only the config file that was asked for, never over one already there. With no `wanted`
 * (the starter scaffold) it writes all of them.
 */
export async function writeAgentConfigFiles(
  handle: FileSystemDirectoryHandle,
  launch: McpServerLaunch,
  wanted?: readonly string[],
): Promise<{ created: number; skipped: number }> {
  const want = (fileName: string) => !wanted || wanted.includes(fileName);
  let created = 0;
  let skipped = 0;
  const count = (result: 'created' | 'skipped') => {
    if (result === 'created') created += 1;
    else skipped += 1;
  };
  if (want('.mcp.json')) {
    count(await writeRootFileIfMissing(handle, '.mcp.json', buildVaultMcpConfigJson(launch)));
  }
  if (want('.mcp.json.example')) {
    count(
      await writeRootFileIfMissing(
        handle,
        '.mcp.json.example',
        buildMcpConfigJson(folderNameOnDisk(handle), null, launch),
      ),
    );
  }
  try {
    if (!want('.codex/config.toml')) return { created, skipped };
    const codexDir = await handle.getDirectoryHandle('.codex', {
      create: true,
    });
    count(
      await writeRootFileIfMissing(
        codexDir,
        'config.toml',
        buildCodexConfigToml('.', launch),
      ),
    );
  } catch {
    skipped += 1;
  }
  return { created, skipped };
}

/**
 * Takes Atlas's own entry out of the folder's `.mcp.json` and keeps every other byte; a file that
 * held nothing else is removed. Returns the Undo, which puts the exact text back and is refused once
 * anything else wrote the file.
 */
export async function removeMcpJsonEntry(handle: FileSystemDirectoryHandle): Promise<() => Promise<void>> {
  const file = await handle.getFileHandle(MCP_CONFIG_PATH);
  const before = await (await file.getFile()).text();
  const after = withoutAtlasEntry(before);
  if (after === null) {
    await removeFile(handle, MCP_CONFIG_PATH, { text: before });
    return () => createFile(handle, MCP_CONFIG_PATH, before);
  }
  await replaceFile(file, after, { text: before });
  return () => replaceFile(file, before, { text: after });
}
