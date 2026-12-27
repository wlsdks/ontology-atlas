import { asRecord, textValue } from '../adapter-json';

/**
 * The tool's machine name, from the fields an adapter sends beside the title: Claude's
 * `_meta.claudeCode.toolName`, then the call's `name`. Claude titles an MCP call `<server>: <tool>`
 * (0.117.1), words for a person, and a shell call's title is its command, so neither title names a tool.
 */
export function structuredToolName(toolCall: Record<string, unknown>): string | null {
  return textValue(asRecord(asRecord(toolCall._meta).claudeCode).toolName) ?? textValue(toolCall.name);
}

/**
 * The title a conversation row keeps. An MCP call keeps its `mcp__<server>__<tool>` name, which its
 * label, the map's presentation and the analysis record all read; any other call keeps its own title.
 */
export function rowTitle(update: Record<string, unknown>): string | null {
  const name = structuredToolName(update);
  if (name?.startsWith('mcp__')) return name;
  return typeof update.title === 'string' ? update.title : null;
}
