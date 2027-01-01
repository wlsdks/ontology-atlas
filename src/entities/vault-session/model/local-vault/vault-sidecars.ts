import {
  buildCodexConfigToml,
  buildMcpConfigJson,
  buildVaultMcpConfigJson,
} from '../../lib/agent-mcp-config';
import { readMcpJson, withoutAtlasEntry, type McpEntryOnDisk } from '../../lib/mcp-json-entry';
import { createFile, createFileUnlessThere, openToChange, removeFile, replaceFile } from '@/shared/lib/vault-folder/checked-save';
import { listTauriVaultLinks } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { folderNameOnDisk, getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { toldRecord } from '@/shared/lib/vault-folder/told-record';
import {
  ABSENT_MAP_ANALYSIS_RECORD,
  nativeMapAnalysisRecord,
  type MapAnalysisRecordState,
} from '@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record';
import { ABSENT_AGENT_ACTIVITY_LOG, type AgentActivityLogRead } from '@/shared/lib/agent-activity/agent-activity-log';
import { NO_AGENT_WORK, type AgentWorkRead } from '@/shared/lib/agent-activity/agent-work';
import { bundledServerLaunch, inspectMcpServerLaunch, type McpServerLaunch } from '@/shared/config';
import { readBundledMcpServer } from '@/shared/lib/desktop-shell/tauri-bundled-mcp-server';
import { NO_AGENT_ACTIVITY, agentActivityStatusOf, type AgentActivityStatus } from '../agent-activity-status';
import {
  CODEX_CONFIG_PATH,
  MCP_CONFIG_EXAMPLE_PATH,
  MCP_CONFIG_PATH,
  type VaultSidecar,
} from './sidecar-paths';
import { CodedFailure } from '@/shared/lib/failures/failure-code';

export interface AgentConfigStatus {
  mcpJson: boolean;
  codexConfig: boolean;
  mcpExample: boolean;
  mcpJsonValid?: boolean;
  /** `.mcp.json` holds other settings and no entry for this folder: not one that cannot be read. */
  mcpJsonLacksEntry?: boolean;
  /** This folder's entry as it stands in `.mcp.json`; `null` without one. */
  mcpJsonEntry?: McpEntryOnDisk | null;
  /** The file, or the folder it lies in, is a link, which Atlas neither follows nor writes over. */
  mcpJsonLinked?: boolean;
  codexConfigLinked?: boolean;
  codexConfigValid?: boolean;
  /** `.codex/config.toml` names no `ontology-atlas` server: another tool's settings, not a broken file. */
  codexConfigLacksEntry?: boolean;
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

/** Whether a line outside a list or a long text is neither a table's name nor a setting. Atlas reads no TOML whole, so a fault inside a value is not seen. */
function isBrokenToml(raw: string): boolean {
  let depth = 0;
  let isLongText = false;
  for (const line of raw.split('\n')) {
    const quotes = line.match(/"""|'''/g)?.length ?? 0;
    if (isLongText || quotes > 0) {
      isLongText = quotes % 2 === 1 ? !isLongText : isLongText;
      continue;
    }
    const plain = line.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""').replace(/#.*/, '').trim();
    if (plain === '') continue;
    const opens = plain.split('[').length - plain.split(']').length;
    if (depth === 0 && (plain.startsWith('[') ? opens !== 0 : !plain.includes('='))) return true;
    depth = Math.max(0, depth + opens);
  }
  return depth > 0 || isLongText;
}

/** Whether no line but a comment names this folder's server, however its table is spelled. */
export function codexTomlLacksEntry(raw: string | null): boolean {
  return raw !== null && !isBrokenToml(raw) && !raw.split('\n').some((line) => !line.trimStart().startsWith('#') && line.includes('ontology-atlas'));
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

/** Whether the folder's own name `name` is a link to a file elsewhere. Asked of the app; a browser shows none. */
async function isLink(handle: FileSystemDirectoryHandle, name: string, folder = ''): Promise<boolean> {
  const rootPath = getTauriVaultRootPath(handle);
  return rootPath !== undefined && (await listTauriVaultLinks(rootPath, folder)).includes(name);
}

async function readAgentConfigStatus(
  handle: FileSystemDirectoryHandle,
): Promise<AgentConfigStatus> {
  const mcpJsonText = await readTextFileIfPresent(handle, MCP_CONFIG_PATH);
  const mcpExampleText = await readTextFileIfPresent(handle, MCP_CONFIG_EXAMPLE_PATH);
  const codexConfigText = await readTextFileIfPresent(handle, CODEX_CONFIG_PATH);
  const { empty, lacksEntry, entry } = readMcpJson(mcpJsonText);
  // A listing that fails must not keep the folder from opening; the removal asks again and then refuses.
  const isShownAsLink = (name: string, folder?: string) => isLink(handle, name, folder).catch(() => false);
  const linked = (entry !== null || mcpJsonText === null) && (await isShownAsLink(MCP_CONFIG_PATH));
  const [codexFolder, codexFile] = CODEX_CONFIG_PATH.split('/') as [string, string];
  const codexLinked = codexConfigText === null && ((await isShownAsLink(codexFolder)) || (await isShownAsLink(codexFile, codexFolder)));
  return {
    // One that holds nothing is as good as none: Connect writes it.
    mcpJson: mcpJsonText !== null && !empty,
    codexConfig: codexConfigText !== null,
    mcpExample: mcpExampleText !== null,
    mcpJsonValid: looksLikeOmotMcpJson(mcpJsonText, { expectedVault: '.' }),
    mcpJsonLacksEntry: lacksEntry,
    mcpJsonEntry: entry && linked ? { ...entry, blocked: 'mcp-file-linked' } : entry,
    mcpJsonLinked: linked && entry === null,
    codexConfigLinked: codexLinked,
    codexConfigValid: looksLikeOmotCodexToml(codexConfigText, { expectedVault: '.' }),
    codexConfigLacksEntry: codexTomlLacksEntry(codexConfigText),
    codexRegisteredCommand: readOmotCodexCommand(codexConfigText),
    mcpExampleValid: looksLikeOmotMcpJson(mcpExampleText),
  };
}

/** Not read, it is not known whether an agent is at work: that is no idle vault. */
async function readAgentActivityStatus(handle: FileSystemDirectoryHandle): Promise<AgentActivityStatus> {
  const told = await toldRecord('vault_agent_heartbeat', handle);
  return told.kind === 'gone' ? NO_AGENT_ACTIVITY : agentActivityStatusOf(told);
}

/** Leaves out the time the record was read at, which a reread of the same lines changes. */
export function comparableMapAnalysisRecord(record: MapAnalysisRecordState): MapAnalysisRecordState | Omit<Extract<MapAnalysisRecordState, { kind: 'read' }>, 'readAtMs'> {
  return record.kind === 'read' ? { kind: record.kind, analyses: record.analyses, newerLines: record.newerLines } : record;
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
  agentWork: AgentWorkRead;
  mapAnalysisRecord: MapAnalysisRecordState;
}

const SIDECAR_READERS: {
  [Sidecar in VaultSidecar]: (handle: FileSystemDirectoryHandle) => Promise<VaultSidecarStatuses[Sidecar]>;
} = {
  agentConfigStatus: readAgentConfigStatus,
  agentActivityStatus: readAgentActivityStatus,
  agentActivityLog: readAgentActivityLog,
  agentWork: readAgentWork,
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

/** Whether a screen that shows `shown` would show the same with the states `read` holds in place of its own. */
export function sameSidecarStatuses(shown: { [Sidecar in VaultSidecar]: VaultSidecarStatuses[Sidecar] | null }, read: Partial<VaultSidecarStatuses>): boolean {
  return (Object.keys(read) as VaultSidecar[]).every((sidecar) =>
    structurallyEqualStatus(comparable(shown[sidecar]), comparable(read[sidecar])));
}

function comparable(status: VaultSidecarStatuses[VaultSidecar] | null | undefined) {
  return status && 'kind' in status && status.kind === 'read' && 'readAtMs' in status ? comparableMapAnalysisRecord(status) : status;
}

/**
 * The log as Rust tells it. A folder no agent has written to has no log, and neither has one that is
 * gone; any other failure is `unreadable`, so the inbox says it could not read rather than "nothing on
 * record". The folder still opens either way.
 */
export async function readAgentActivityLog(handle: FileSystemDirectoryHandle): Promise<AgentActivityLogRead> {
  const told = await toldRecord('vault_activity_log', handle);
  return told.kind === 'gone' ? ABSENT_AGENT_ACTIVITY_LOG : told;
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

async function readAgentWork(handle: FileSystemDirectoryHandle): Promise<AgentWorkRead> {
  const told = await toldRecord('vault_agent_work', handle);
  return told.kind === 'gone' ? NO_AGENT_WORK : told;
}

async function writeRootFileIfMissing(
  handle: FileSystemDirectoryHandle,
  fileName: string,
  content: string,
): Promise<'created' | 'skipped'> {
  return (await createFileUnlessThere(handle, fileName, content)) ? 'created' : 'skipped';
}

/** Makes the file, or fills one that holds nothing: `{}` or an empty `mcpServers`. */
async function writeMcpJson(handle: FileSystemDirectoryHandle, content: string): Promise<'created' | 'skipped'> {
  if ((await writeRootFileIfMissing(handle, MCP_CONFIG_PATH, content)) === 'created') return 'created';
  const file = await openToChange(handle, MCP_CONFIG_PATH);
  if (!readMcpJson(file.text).empty) return 'skipped';
  await file.write(content);
  return 'created';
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
    count(await writeMcpJson(handle, buildVaultMcpConfigJson(launch)));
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
 * held nothing else is removed. `seen` is the entry the person was shown: another one there now is
 * refused, as is a link, whose removal would leave the file it names behind. Returns the Undo, which
 * puts the exact text back and is refused once anything else wrote the file.
 */
export async function removeMcpJsonEntry(handle: FileSystemDirectoryHandle, seen: string): Promise<() => Promise<void>> {
  if (await isLink(handle, MCP_CONFIG_PATH)) throw new CodedFailure('mcp-file-linked', MCP_CONFIG_PATH);
  const file = await openToChange(handle, MCP_CONFIG_PATH);
  const before = file.text;
  if (before === null) throw new CodedFailure('mcp-entry-changed', MCP_CONFIG_PATH);
  const { entry } = readMcpJson(before);
  if (entry?.blocked) throw new CodedFailure(entry.blocked, MCP_CONFIG_PATH);
  if (entry?.shown !== seen) throw new CodedFailure('mcp-entry-changed', MCP_CONFIG_PATH);
  const after = withoutAtlasEntry(before);
  if (after === null) {
    await removeFile(handle, MCP_CONFIG_PATH, { text: before });
    return () => createFile(handle, MCP_CONFIG_PATH, before);
  }
  await file.write(after);
  return async () => replaceFile(await handle.getFileHandle(MCP_CONFIG_PATH), before, { text: after });
}
