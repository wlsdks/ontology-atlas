/** Renders the MCP registration config and the Codex add command a coding agent needs to open a vault. */

import type { McpServerLaunch } from '@/shared/config';

import { shownEntryOf } from './mcp-json-entry';

/** The installed app passes its bundled binary path; the web uses a source-checkout placeholder. */
const SOURCE_CHECKOUT_PLACEHOLDER: McpServerLaunch = {
  kind: 'source-checkout',
  command: 'node',
  args: [`<absolute path to your ontology-atlas checkout>/mcp/src/index.js`],
};

function resolveLaunch(launch?: McpServerLaunch | null): McpServerLaunch {
  return launch ?? SOURCE_CHECKOUT_PLACEHOLDER;
}

/**
 * MCP config template to register an AI agent (Claude Code, Cursor, …) from
 * a different working directory. `OATLAS_VAULT` must be the absolute path to
 * the vault folder — the browser cannot know it. `projectRoot` is the code the vault describes: a
 * server started elsewhere cannot find code that is in no Git repository.
 */
export function buildMcpConfigJson(
  vaultName: string,
  vaultPath?: string | null,
  launch?: McpServerLaunch | null,
  projectRoot?: string | null,
): string {
  return buildMcpConfigJsonForVault(
    vaultPath ?? `<absolute path to your ${vaultName} folder>`,
    launch,
    projectRoot,
  );
}

/**
 * Ready-to-use MCP config for opening the vault folder itself in Claude Code
 * or Cursor. `OATLAS_VAULT=.` keeps the config portable inside the folder.
 */
export function buildVaultMcpConfigJson(launch?: McpServerLaunch | null): string {
  return buildMcpConfigJsonForVault('.', launch);
}

/** The one member to add inside another tool's `mcpServers`: a whole file pasted there breaks its JSON. */
export function buildVaultMcpEntry(launch?: McpServerLaunch | null): string {
  return `"ontology-atlas": ${JSON.stringify(vaultEntry('.', launch), null, 2)}`;
}

/** The entry Atlas writes for the open folder, as `shownEntryOf` draws the one on disk beside it. */
export function shownVaultMcpEntry(launch?: McpServerLaunch | null): string {
  return shownEntryOf(vaultEntry('.', launch));
}

function vaultEntry(omotVault: string, launch?: McpServerLaunch | null, projectRoot?: string | null) {
  const { command, args } = resolveLaunch(launch);
  return { command, args, env: { OATLAS_VAULT: omotVault, ...(projectRoot ? { OATLAS_REPO_ROOT: projectRoot } : {}) } };
}

function buildMcpConfigJsonForVault(
  omotVault: string,
  launch?: McpServerLaunch | null,
  projectRoot?: string | null,
): string {
  return JSON.stringify({ mcpServers: { 'ontology-atlas': vaultEntry(omotVault, launch, projectRoot) } }, null, 2) + '\n';
}

/**
 * Codex MCP config. Defaults to the vault folder itself, but can also render
 * the codebase-root template where `OATLAS_VAULT` must be an absolute path.
 */
export function buildCodexConfigToml(
  omotVault = '.',
  launch?: McpServerLaunch | null,
): string {
  const resolved = resolveLaunch(launch);
  return [
    '[mcp_servers.ontology-atlas]',
    `command = ${JSON.stringify(resolved.command)}`,
    `args = ${JSON.stringify(resolved.args)}`,
    '',
    '[mcp_servers.ontology-atlas.env]',
    `OATLAS_VAULT = ${JSON.stringify(omotVault)}`,
    '',
  ].join('\n');
}

export function buildCodexConfigTomlTemplate(
  vaultName: string,
  vaultPath?: string | null,
  launch?: McpServerLaunch | null,
): string {
  return buildCodexConfigToml(
    vaultPath ?? `<absolute path to your ${vaultName} folder>`,
    launch,
  );
}

export function buildCodexMcpAddCommandTemplate(
  vaultName: string,
  vaultPath?: string | null,
  launch?: McpServerLaunch | null,
  projectRoot?: string | null,
): string {
  return addCommandOf(
    ['codex', 'mcp', 'add', 'ontology-atlas'],
    '--env',
    { OATLAS_VAULT: vaultPath ?? `<absolute path to your ${vaultName} folder>`, OATLAS_REPO_ROOT: projectRoot },
    launch,
  );
}

/**
 * Registers the folder with Claude Code for the project it maps. Claude Code keeps the entry in its
 * own settings under the Git repository of the folder it runs in, so the command goes to the project
 * first, and refuses a name it already holds there, so the entry before it is removed. Without a
 * `projectRoot` the person fills in that folder, and the command names no code.
 */
export function buildClaudeMcpAddCommand(
  vaultPath: string,
  projectRoot: string | null,
  launch?: McpServerLaunch | null,
): string {
  const startFolder = projectRoot ?? '<absolute path to the folder you start Claude Code in>';
  const add = addCommandOf(
    ['claude', 'mcp', 'add', 'ontology-atlas'],
    '-e',
    { OATLAS_VAULT: vaultPath, OATLAS_REPO_ROOT: projectRoot },
    launch,
  );
  return `cd ${shellQuote(startFolder)} && { claude mcp remove ontology-atlas -s local 2>/dev/null; ${add}; }`;
}

function addCommandOf(
  head: readonly string[],
  envFlag: string,
  env: Readonly<Record<string, string | null | undefined>>,
  launch?: McpServerLaunch | null,
): string {
  const resolved = resolveLaunch(launch);
  return [
    ...head,
    ...Object.entries(env).flatMap(([name, value]) => (value ? [envFlag, `${name}=${shellQuote(value)}`] : [])),
    '--',
    shellQuote(resolved.command),
    ...resolved.args.map(shellQuote),
  ].join(' ');
}

/** A value as one word of a shell command, whatever it holds. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}
