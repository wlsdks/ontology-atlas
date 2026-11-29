import type { NormalizedToolCall } from '../providers/provider-adapter';
import type { AgentToolDefinition, ToolExecution } from './agent-tool';
import { wrapUntrusted } from './agent-tool';

/**
 * The vault agent's tools are the bundled MCP server's: the same server Claude Code and Codex run,
 * asked through the installed app. A read is sent at once. A write is sent at once when the write
 * policy lets it apply without a card; otherwise it waits on the turn's card, which shows the
 * exact text the person decides on: the server's own `confirm: false` preview for a tool that has
 * one, and the exact arguments for a tool that has none. Nothing here writes a file.
 */

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  previews: boolean;
}

export interface McpToolReply {
  text: string;
  isError: boolean;
}

/** One write that waits for the person, with the exact text the card shows. */
export interface WaitingToolCall {
  id: string;
  name: string;
  /** What Apply sends: for a previewed tool, `confirm: true`. */
  args: Record<string, unknown>;
  /** The server's preview reply, or the arguments as sent. */
  shown: string;
  shownKind: 'preview' | 'arguments';
}

export interface McpToolExecutorDeps {
  tools: readonly McpTool[];
  call(name: string, args: Record<string, unknown>): Promise<McpToolReply>;
  /** The write policy: true applies now, false waits on the card. Asked once per write. */
  appliesWithoutCard(name: string, args: Record<string, unknown>): boolean | Promise<boolean>;
  /**
   * Whether a `confirm: false` preview with these arguments may run before the person decides. A
   * preview writes nothing but inspects the folder it names, so one naming a folder the person did
   * not open waits on the card, shown as its arguments, and no preview is asked.
   */
  mayPreview(name: string, args: Record<string, unknown>): boolean;
  /** Whether a read's path arguments stay in the opened folders; one that does not is refused unsent. */
  mayRead(name: string, args: Record<string, unknown>): boolean;
  /** A write is about to be sent. */
  beforeWrite?(name: string): void;
  /** A write was sent to the server, with what it answered. */
  onWriteSent?(name: string, args: Record<string, unknown>, reply: McpToolReply): void;
}

export function agentToolsFrom(tools: readonly McpTool[]): AgentToolDefinition[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema as AgentToolDefinition['parameters'],
    effect: tool.readOnly ? 'read' : 'write',
  }));
}

const SLUG_FIELD = /"slug"\s*:\s*"((?:[^"\\]|\\.)+)"/g;

/** The concept slugs a reply names, read from the text that was actually sent. */
export function slugsInReply(text: string): string[] {
  const slugs = new Set<string>();
  for (const match of text.matchAll(SLUG_FIELD)) {
    try {
      slugs.add(JSON.parse(`"${match[1]}"`) as string);
    } catch {
      // A slug cut in half by the reply limit was not read whole.
    }
  }
  return [...slugs];
}

function targetOf(args: Record<string, unknown>): string {
  for (const key of ['slug', 'path', 'from', 'projectSlug', 'id']) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  for (const key of ['slugs', 'concepts', 'relations']) {
    const value = args[key];
    if (Array.isArray(value) && value.length > 0) return `${value.length} ${key}`;
  }
  return '';
}

function execution(
  name: string,
  args: Record<string, unknown>,
  content: string,
  outcome: ToolExecution['outcome'],
  isError: boolean,
  readSlugs: string[] = [],
): ToolExecution {
  const target = targetOf(args);
  return {
    content,
    isError,
    outcome,
    target,
    summary: target ? `${name} ${target}` : name,
    readSlugs,
    vaultChars: outcome === 'ok' || outcome === 'error' ? content.length : 0,
  };
}

export function createMcpToolExecutor(deps: McpToolExecutorDeps) {
  const byName = new Map(deps.tools.map((tool) => [tool.name, tool]));
  const waiting: WaitingToolCall[] = [];
  const state = { writesSent: 0 };
  let sequence = 0;

  function answered(name: string, args: Record<string, unknown>, reply: McpToolReply): ToolExecution {
    const content = wrapUntrusted(reply.text);
    return execution(name, args, content, reply.isError ? 'error' : 'ok', reply.isError, reply.isError ? [] : slugsInReply(reply.text));
  }

  async function sent(name: string, args: Record<string, unknown>): Promise<ToolExecution> {
    return answered(name, args, await deps.call(name, args));
  }

  async function execute(call: NormalizedToolCall): Promise<ToolExecution> {
    const tool = byName.get(call.name);
    if (!tool) {
      return execution(call.name, {}, JSON.stringify({ error: 'unknown_tool', tools: [...byName.keys()] }), 'unknown-tool', true);
    }
    if (call.argsInvalid || !call.args || typeof call.args !== 'object' || Array.isArray(call.args)) {
      return execution(call.name, {}, JSON.stringify({ error: 'invalid_arguments' }), 'args-invalid', true);
    }
    const args = call.args as Record<string, unknown>;
    if (tool.readOnly) {
      if (!deps.mayRead(call.name, args)) {
        return execution(call.name, args, JSON.stringify({ error: 'path_outside_opened_folders' }), 'error', true);
      }
      return sent(call.name, args);
    }
    const previewAllowed = tool.previews && deps.mayPreview(call.name, { ...args, confirm: false });
    // A preview the model asked for changes nothing, so within the opened folders it goes like a read.
    if (tool.previews && args.confirm === false && previewAllowed) return sent(call.name, args);
    if (args.confirm !== false && await deps.appliesWithoutCard(call.name, args)) {
      deps.beforeWrite?.(call.name);
      state.writesSent += 1;
      const reply = await deps.call(call.name, args);
      deps.onWriteSent?.(call.name, args, reply);
      return answered(call.name, args, reply);
    }
    sequence += 1;
    const id = `${call.id || 'call'}-${sequence}`;
    if (previewAllowed && args.confirm !== false) {
      const preview = await deps.call(call.name, { ...args, confirm: false });
      if (preview.isError) {
        return execution(call.name, args, wrapUntrusted(preview.text), 'error', true);
      }
      waiting.push({ id, name: call.name, args: { ...args, confirm: true }, shown: preview.text, shownKind: 'preview' });
    } else {
      waiting.push({ id, name: call.name, args, shown: JSON.stringify(args, null, 2), shownKind: 'arguments' });
    }
    return execution(
      call.name,
      args,
      JSON.stringify({
        ok: false,
        waitingForPerson: true,
        message: 'Nothing was written yet. The person sees this change on a card when your turn ends and decides. Do not send it again.',
      }),
      'blocked-write',
      false,
    );
  }

  return {
    execute,
    waiting,
    /** Writes sent without a card this turn. */
    get writesSent() { return state.writesSent; },
  };
}
