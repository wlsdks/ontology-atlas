import { VAULT_MCP_SERVER_NAME } from '@/shared/config';
import type { Does } from '@/shared/contract/task-asks';

import { PATH_ARGUMENT_KEYS } from '../permissions/permission-request';

const KIND_BY_TOOL: Readonly<Record<string, string>> = {
  Read: 'read', NotebookRead: 'read',
  Glob: 'search', Grep: 'search', LS: 'search',
  WebFetch: 'fetch', WebSearch: 'fetch',
  Edit: 'edit', MultiEdit: 'edit', Write: 'edit', NotebookEdit: 'edit',
  Bash: 'execute', PowerShell: 'execute',
  Task: 'think', Agent: 'think',
  ExitPlanMode: 'switch_mode', EnterPlanMode: 'switch_mode',
};

const KIND_BY_ACT: Readonly<Record<Does, string>> = { read: 'read', search: 'search', change: 'edit', run: 'execute', agent: 'think', other: 'other' };

/** An unknown tool is `other`, which no rule takes for a read. */
export const kindOfTool = (tool: string): string => (Object.hasOwn(KIND_BY_TOOL, tool) ? KIND_BY_TOOL[tool]! : 'other');

/** What a step did, where its tool is one the table does not hold. */
export const kindOfStep = (tool: string, does: Does): string => (Object.hasOwn(KIND_BY_TOOL, tool) ? KIND_BY_TOOL[tool]! : tool.startsWith('mcp__') ? 'other' : KIND_BY_ACT[does]);

const MCP_NAME = /^mcp__(.+?)__(.+)$/;

/**
 * The name the page knows a tool by. Every rule and row tells Atlas's own tools by the server's name, and
 * another server may carry that very name: only what Rust says of the call decides who has it here.
 */
export function pageToolName(tool: string, isAtlas: boolean): string {
  const [, server, own] = MCP_NAME.exec(tool) ?? [];
  if (!server || !own) return tool;
  if (isAtlas) return `mcp__${VAULT_MCP_SERVER_NAME}__${own}`;
  return server === VAULT_MCP_SERVER_NAME ? `mcp__other-${server}__${own}` : tool;
}

/** The whole path of a file told from the conversation's folder. */
export function wholePath(file: string, folder: string): string {
  if (/^(?:[/\\~]|[A-Za-z]:[/\\])/.test(file)) return file;
  const separator = folder.includes('\\') && !folder.includes('/') ? '\\' : '/';
  return `${folder.replace(/[/\\]+$/, '')}${separator}${file}`;
}

const PATHS: ReadonlySet<string> = new Set([...PATH_ARGUMENT_KEYS, 'notebook_path']);

/** One argument told as a drawn field: a text as it is, all else as JSON. A path is never read as JSON. */
export function argumentOf({ name, value }: { name: string; value: string }): unknown {
  if (PATHS.has(name)) return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
