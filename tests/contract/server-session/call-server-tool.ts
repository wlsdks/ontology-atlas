import { join } from 'node:path';

import { builtProgram } from '../../../mcp/src/index.js';
import { runJsonRpcProcess } from '../../../scripts/lib/mcp-test-rpc.mjs';

/** What one `tools/call` answered: the structured answer, or the text of an error. */
export interface ServerToolAnswer {
  isError: boolean;
  value: unknown;
}

interface RpcResponse {
  id?: number;
  result?: { isError?: boolean; structuredContent?: unknown; content?: Array<{ text?: string }> };
  error?: { message?: string };
}

export interface ServerToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ServerSessionOptions {
  /** The code folder the launcher names: the vault itself by default, `null` to name none, as a client config that gives only the vault does. */
  repoRoot?: string | null;
  /** The folder the server starts in, which it searches for a repository when none is named; this checkout by default. */
  startIn?: string;
  /** The name the client greets the server with. */
  clientName?: string;
}

const runServer = runJsonRpcProcess as unknown as (options: Record<string, unknown>) => Promise<{
  responses: RpcResponse[];
}>;

const FIRST_REQUEST_ID = 2;

function answerOf(response: RpcResponse | undefined): ServerToolAnswer {
  if (!response) return { isError: true, value: 'no response' };
  if (response.error) return { isError: true, value: response.error.message };
  const result = response.result;
  if (result?.structuredContent !== undefined) return { isError: Boolean(result.isError), value: result.structuredContent };
  const text = result?.content?.[0]?.text ?? '';
  try {
    return { isError: Boolean(result?.isError), value: JSON.parse(text) as unknown };
  } catch {
    return { isError: Boolean(result?.isError), value: text };
  }
}

let hasLaunched = false;

/**
 * What starts the server: first `mcp/src/index.js`, the command every client config names, which
 * refuses a program older than its sources, then the program it chose itself. The launcher holds no
 * server logic, and its Node and its look at each source cost more than the program's whole session.
 */
function serverCommand(): { command: string; args: string[] } {
  const built = hasLaunched ? builtProgram(process.cwd()) : null;
  return built ? { command: built.program, args: [] } : { command: process.execPath, args: [join(process.cwd(), 'mcp', 'src', 'index.js')] };
}

/**
 * Calls tools of the MCP server over stdio, the way an agent does, in one session over `vault`, so
 * the answers are the installed server's.
 */
export async function callServerTools(
  vault: string,
  calls: readonly ServerToolCall[],
  options: ServerSessionOptions = {},
): Promise<ServerToolAnswer[]> {
  // `undefined` starts the server without the variable, even when this process has it.
  const repoRoot = options.repoRoot === null ? undefined : (options.repoRoot ?? vault);
  const { responses } = await runServer({
    ...serverCommand(),
    timeoutMs: 60_000,
    cwd: options.startIn,
    env: { ...process.env, OATLAS_VAULT: vault, OATLAS_REPO_ROOT: repoRoot },
    requests: [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: options.clientName ?? 'contract-test', version: '1' } } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      ...calls.map((call, index) => ({
        jsonrpc: '2.0',
        id: FIRST_REQUEST_ID + index,
        method: 'tools/call',
        params: { name: call.name, arguments: call.arguments },
      })),
    ],
  });
  hasLaunched = true;
  return calls.map((_call, index) => answerOf(responses.find((response) => response.id === FIRST_REQUEST_ID + index)));
}

export async function callServerTool(
  vault: string,
  name: string,
  args: Record<string, unknown>,
  options: ServerSessionOptions = {},
): Promise<ServerToolAnswer> {
  const [answer] = await callServerTools(vault, [{ name, arguments: args }], options);
  return answer;
}
