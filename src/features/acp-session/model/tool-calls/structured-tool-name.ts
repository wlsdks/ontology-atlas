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
 * Where Claude says a server's definition came from when a settings file defined it, not the host that
 * started the session (`sdk.d.ts`, `mcpServer.source`). The open folder can carry such a file, and the
 * server it names can take Atlas's name.
 */
const CONFIGURED_SERVER_SOURCES: ReadonlySet<string> = new Set([
  'project', 'local', 'user', 'plugin', 'managed', 'enterprise', 'claudeai',
]);

/**
 * The tool name a permission answer may rest on; null when the request gives none to trust: two fields
 * that name different tools, or an MCP tool served from a settings file.
 */
export function trustedToolName(toolCall: Record<string, unknown>): string | null {
  const claude = asRecord(asRecord(toolCall._meta).claudeCode);
  const own = textValue(claude.toolName);
  const name = textValue(toolCall.name);
  if (own && name && own !== name) return null;
  const tool = own ?? name;
  const source = textValue(asRecord(claude.mcpServer).source);
  if (tool?.startsWith('mcp__') && source && CONFIGURED_SERVER_SOURCES.has(source)) return null;
  return tool;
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
