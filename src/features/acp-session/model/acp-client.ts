/**
 * Line-delimited JSON-RPC ACP client: `session/request_permission` and `session/update`, and the
 * `terminal/*` methods for a fix session only.
 * Never pick `allow_always` for the user (it grants the directory); inside-vault is decided in Rust.
 */

import { atlasToolMode, isFixCommandTool } from './permissions/atlas-tool-policy';
import { shellCommandOf } from './permissions/shell-command';
import {
  createMcpToolCorrelation,
  isMcpToolApproval,
  type CorrelatedMcpToolContext,
} from './permissions/mcp-tool-correlation';
import { cancelledOutcome, autoAllowOption, permissionOutcome, selectedOutcome } from './permissions/permission-answer';
import { toPermissionRequest, type AcpPermissionRequest } from './permissions/permission-request';
import { readTerminalRequest, terminalCard } from './permissions/terminal-card';
import { readSessionChoices, type AcpSessionChoices } from './session-choices/acp-session-choices';
import { asRecord, textValue } from './adapter-json';
import { readSessionSummaries, type AcpSessionSummary } from './session-summaries';
import type {
  AcpPermissionVerdict,
  AcpTerminalCreated,
  AcpTerminalExit,
  AcpTerminalOutput,
  AcpTerminalRequest,
} from '@/shared/lib/agent-chat/tauri-acp';
import { deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';

export interface AcpTransport {
  send(line: string): void | Promise<void>;
  subscribe(onLine: (line: string) => void): () => void;
}

/** Only the handshake and queries time out; a conversation turn (`prompt`) can take longer. */
const CALL_TIMEOUT_MS = 45_000;

export interface AcpClientHandlers {
  onUpdate?: (update: Record<string, unknown>, context: { sessionId: string | null }) => void;
  /**
   * Reports a read allowed without asking the screen: that path skips `askUser`, where unattended rounds
   * record their standing scope, so without this a pass can finish with a ledger that says it reached no vault tool.
   */
  onAutoAllowed?: (request: AcpPermissionRequest) => void;
  /** The vault MCP server wired into the session: only its read tools are auto-allowed; omitted, the classification is off. */
  vaultMcpServerName?: string;
  verdict: (filePath: string | null) => Promise<AcpPermissionVerdict>;
  /** Rust's verdict on a shell command (`acp_command_verdict`); omitted, every command asks. */
  commandVerdict?: (command: string, cwd: string | null) => Promise<AcpPermissionVerdict>;
  /** The chosen `optionId`, or null for a rejection. With no screen or no answer, rejection is the default: an unasked question counted as allowed is no gate. */
  askUser: (request: AcpPermissionRequest) => Promise<string | null>;
  /**
   * True once the screen asked the agent to cancel the turn, which a stop does too. Every request arriving
   * after that, before any automatic allow, and every one still waiting for an answer gets the `cancelled`
   * outcome, as the protocol requires of a client that sent `session/cancel`.
   */
  cancelRequested?: () => boolean;
  onProtocolNotice?: (message: string) => void;
  terminal?: AcpTerminalHandlers;
  /** A session started for a fix: Atlas's server there has `run_in_fix_worktree`, whose request is marked `fixCommand`. */
  fixSession?: boolean;
}

/**
 * A fix session's terminals, all decided in Rust (`acp_terminal.rs`): a command inside the fix runs
 * sandboxed at once; any other comes back as a card for the person. Given, the client declares the
 * ACP `terminal` capability; omitted, it declares none and refuses every `terminal/*` request.
 */
export interface AcpTerminalHandlers {
  create(request: AcpTerminalRequest, approval: string | null): Promise<AcpTerminalCreated>;
  output(terminalId: string): Promise<AcpTerminalOutput>;
  waitForExit(terminalId: string): Promise<AcpTerminalExit>;
  kill(terminalId: string): Promise<void>;
  release(terminalId: string): Promise<void>;
}

interface PendingCall {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  extend: () => void;
}


const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

/** An error the agent answered, with its JSON-RPC code; the message stays the error object as sent. */
export class AcpRpcError extends Error {
  readonly code: number | null;
  constructor(error: unknown) {
    super(JSON.stringify(error));
    this.name = 'AcpRpcError';
    const code = (error as { code?: unknown } | null)?.code;
    this.code = typeof code === 'number' ? code : null;
  }
}

export interface AcpClient {
  initialize(): Promise<Record<string, unknown>>;
  newSession(params: {
    cwd: string;
    mcpServers?: unknown[];
    appendSystemPrompt?: string;
  }): Promise<{ sessionId: string; choices: AcpSessionChoices }>;
  prompt(sessionId: string, blocks: unknown[]): Promise<{ stopReason?: string }>;
  cancel(sessionId: string): Promise<void>;
  /** `[]` when the agent offers no listing; rejects when it offers one and the read failed. */
  listSessions(cwd: string): Promise<AcpSessionSummary[]>;
  loadSession(params: {
    sessionId: string;
    cwd: string;
    mcpServers?: unknown[];
    appendSystemPrompt?: string;
  }): Promise<{ sessionId: string; choices: AcpSessionChoices }>;
  /** Some adapters do not offer this (claude's `session/set_model` is "no such method"), so failure is swallowed and false returned. */
  setModel(sessionId: string, modelId: string): Promise<boolean>;
  setMode(sessionId: string, modeId: string): Promise<boolean>;
  ingest(line: string): void;
  /** Restarts the deadline on every in-flight call: a first launch downloads via `npx` and nothing answers `initialize` meanwhile. */
  extendPendingDeadlines(): void;
  dispose(): void;
}

export function createAcpClient(
  transport: AcpTransport,
  handlers: AcpClientHandlers,
): AcpClient {
  let nextId = 1;
  const pending = new Map<number, PendingCall>();
  const correlation = createMcpToolCorrelation();
  let disposed = false;

  // Failures are reported, not dropped: `void` would not catch a rejection after the adapter died.
  const send = (payload: unknown): Promise<void> => {
    try {
      // A synchronous transport records the line in the same tick; the local bridge's request/response ordering relies on it.
      return Promise.resolve(transport.send(JSON.stringify(payload)));
    } catch (error) {
      return Promise.reject(error);
    }
  };

  const write = (payload: unknown) => {
    void send(payload).catch((error: unknown) => {
      // Writing to an already-finished session is a normal race — kept only as a diagnostic.
      handlers.onProtocolNotice?.(`send-failed: ${String(error)}`);
    });
  };

  const call = (
    method: string,
    params: unknown,
    timeoutMs = CALL_TIMEOUT_MS,
  ): Promise<Record<string, unknown>> => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      let timer: CancelDelay | null = null;
      const arm = () => {
        if (timeoutMs <= 0) return;
        timer?.();
        timer = deadline(() => {
          if (!pending.has(id)) return;
          pending.delete(id);
          reject(new Error(`acp-timeout: ${method}`));
        }, timeoutMs);
      };
      arm();
      const clear = () => {
        timer?.();
      };
      pending.set(id, {
        resolve: (value) => {
          clear();
          resolve(value);
        },
        reject: (error) => {
          clear();
          reject(error);
        },
        extend: arm,
      });
      void send({ jsonrpc: '2.0', id, method, params }).catch((error: unknown) => {
        handlers.onProtocolNotice?.(`send-failed: ${String(error)}`);
        const waiting = pending.get(id);
        if (!waiting) return;
        pending.delete(id);
        waiting.reject(new Error(`acp-send-failed: ${method}: ${String(error)}`));
      });
    });
  };

  const answerPermission = async (
    id: unknown,
    params: Record<string, unknown>,
    correlatedMcpTool: CorrelatedMcpToolContext | null = null,
  ) => {
    const request = toPermissionRequest(params, correlatedMcpTool, id);
    if (handlers.cancelRequested?.()) {
      write({ jsonrpc: '2.0', id, result: cancelledOutcome() });
      return;
    }

    const atlasMode = atlasToolMode(
      request.toolName,
      handlers.vaultMcpServerName ?? '',
    );
    // A fix's command runs in Atlas's sandbox and writes no vault note, so it is no ontology write.
    const fixCommand = handlers.fixSession === true && isFixCommandTool(request.toolName, handlers.vaultMcpServerName ?? '');
    const ontologyWrite = atlasMode === 'write' && !fixCommand;
    /*
     * Answer even when the check fails: a rejected IPC would leave the request unanswered.
     * Undecidable falls through to asking.
     */
    let verdict: AcpPermissionVerdict = 'ask';
    try {
      const shell = shellCommandOf(request);
      verdict = shell
        ? (await handlers.commandVerdict?.(shell.command, shell.cwd)) ?? 'ask'
        : await handlers.verdict(request.filePath);
    } catch (error) {
      handlers.onProtocolNotice?.(`verdict-failed: ${String(error)}`);
    }
    if (handlers.cancelRequested?.()) {
      write({ jsonrpc: '2.0', id, result: cancelledOutcome() });
      return;
    }
    const autoAllow = autoAllowOption(request, atlasMode, verdict);
    if (autoAllow) {
      handlers.onAutoAllowed?.(request);
      write({ jsonrpc: '2.0', id, result: selectedOutcome(autoAllow.optionId) });
      return;
    }

    // An Atlas write, any non-read tool, access outside the vault, or an unknown path: ask the person.
    let chosen: string | null = null;
    try {
      chosen = await handlers.askUser({
        ...request,
        pathVerdict: verdict,
        ...(ontologyWrite ? { reviewKind: 'ontology-write' as const } : {}),
        ...(fixCommand ? { fixCommand: true as const } : {}),
      });
    } catch {
      chosen = null; // a failure while asking is a rejection
    }

    if (handlers.cancelRequested?.()) {
      write({ jsonrpc: '2.0', id, result: cancelledOutcome() });
      return;
    }
    write({ jsonrpc: '2.0', id, result: permissionOutcome(request.options, chosen) });
  };

  const fail = (id: unknown, code: number, message: string) => {
    write({ jsonrpc: '2.0', id, error: { code, message } });
  };

  /** A command Rust refused to run unasked runs only after the person allows the very command Rust kept. */
  const answerTerminalCreate = async (id: unknown, params: Record<string, unknown>, terminal: AcpTerminalHandlers) => {
    const request = readTerminalRequest(params);
    if (!request) {
      fail(id, INVALID_PARAMS, 'terminal/create needs a command');
      return;
    }
    if (handlers.cancelRequested?.()) {
      fail(id, INTERNAL_ERROR, 'cancelled');
      return;
    }
    let created = await terminal.create(request, null);
    if (created.kind === 'needsCard') {
      const card = terminalCard(
        typeof id === 'string' || typeof id === 'number' ? id : null,
        textValue(params.sessionId),
        request,
      );
      let chosen: string | null = null;
      try {
        chosen = await handlers.askUser(card);
      } catch {
        chosen = null;
      }
      const allowed = card.options.find((option) => option.optionId === chosen)?.kind === 'allow_once';
      if (handlers.cancelRequested?.() || !allowed) {
        fail(id, INTERNAL_ERROR, `refused:${created.reason}`);
        return;
      }
      created = await terminal.create(request, created.token);
    }
    if (created.kind !== 'started') {
      fail(id, INTERNAL_ERROR, 'not-started');
      return;
    }
    write({ jsonrpc: '2.0', id, result: { terminalId: created.terminalId } });
  };

  const answerTerminal = async (id: unknown, method: string, params: Record<string, unknown>, terminal: AcpTerminalHandlers) => {
    try {
      if (method === 'terminal/create') {
        await answerTerminalCreate(id, params, terminal);
        return;
      }
      const terminalId = textValue(params.terminalId);
      if (!terminalId) {
        fail(id, INVALID_PARAMS, `${method} needs a terminalId`);
        return;
      }
      let result: Record<string, unknown> = {};
      if (method === 'terminal/output') {
        const { output, truncated, exitStatus } = await terminal.output(terminalId);
        result = exitStatus ? { output, truncated, exitStatus } : { output, truncated };
      } else if (method === 'terminal/wait_for_exit') {
        const { exitCode, signal } = await terminal.waitForExit(terminalId);
        result = { exitCode, signal };
      } else if (method === 'terminal/kill') {
        await terminal.kill(terminalId);
      } else {
        await terminal.release(terminalId);
      }
      write({ jsonrpc: '2.0', id, result });
    } catch (error) {
      fail(id, INTERNAL_ERROR, String(error));
    }
  };

  const handle = (message: Record<string, unknown>) => {
    const method = typeof message.method === 'string' ? message.method : null;
    const hasId = message.id !== undefined && message.id !== null;

    if (method && hasId) {
      if (method === 'session/request_permission') {
        const params = asRecord(message.params);
        if (isMcpToolApproval(params)) {
          const correlatedMcpTool = correlation.take(params);
          if (!correlatedMcpTool) {
            /*
             * A generic card cannot make an unidentified MCP write reviewable: fail closed as `cancelled`, not a
             * synthetic `reject_once` the person never made.
             */
            handlers.onProtocolNotice?.('permission-context-missing:mcp-tool-approval');
            write({ jsonrpc: '2.0', id: message.id, result: cancelledOutcome() });
            return;
          }
          void answerPermission(message.id, params, correlatedMcpTool);
          return;
        }
        void answerPermission(message.id, params);
        return;
      }
      if (handlers.terminal && TERMINAL_METHODS.has(method)) {
        void answerTerminal(message.id, method, asRecord(message.params), handlers.terminal);
        return;
      }
    // An undeclared capability. Staying silent leaves the other side stalled.
      handlers.onProtocolNotice?.(`declined:${method}`);
      write({
        jsonrpc: '2.0',
        id: message.id,
        error: { code: METHOD_NOT_FOUND, message: `capability not declared: ${method}` },
      });
      return;
    }

    if (method) {
      if (method === 'session/update') {
        const params = asRecord(message.params);
        const update = asRecord(params.update);
        correlation.remember(textValue(params.sessionId), update);
        handlers.onUpdate?.(update, { sessionId: textValue(params.sessionId) });
      }
      return;
    }

    const id = typeof message.id === 'number' ? message.id : null;
    if (id === null) return;
    const waiting = pending.get(id);
    if (!waiting) return;
    pending.delete(id);
    if (message.error) {
      waiting.reject(new AcpRpcError(message.error));
      return;
    }
    waiting.resolve(asRecord(message.result));
  };

  const ingest = (line: string) => {
    if (disposed) return;
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
    // A non-protocol line (the adapter's banner, say) is discarded — but not silently.
      handlers.onProtocolNotice?.(`unparsable:${trimmed.slice(0, 120)}`);
      return;
    }
    if (!parsed || typeof parsed !== 'object') return;
    handle(parsed as Record<string, unknown>);
  };

  const unsubscribe = transport.subscribe(ingest);
  /** Set by `initialize`: whether the agent takes ACP's standard `systemPrompt` field. */
  let agentTakesSystemPrompt = false;
  const systemPromptParams = (append: string | undefined) => {
    if (!append) return {};
    // The standard field only where the agent advertises it (codex-acp reads nothing else);
    // older agents still read the `_meta` form.
    return agentTakesSystemPrompt
      ? { systemPrompt: { mode: 'append', content: [{ type: 'text', text: append }] } }
      : { _meta: { systemPrompt: { append } } };
  };

  return {
    initialize: async () => {
      const result = await call('initialize', {
        protocolVersion: 1,
        // File capabilities are not declared; undeclared means "unsupported" (the ACP initialization convention).
        // Only a fix session declares a terminal, which Rust runs in its sandbox.
        clientCapabilities: handlers.terminal ? { terminal: true } : {},
        clientInfo: {
          name: 'ontology-atlas',
          title: 'Ontology Atlas',
          version: import.meta.env.ATLAS_PUBLIC_RELEASE_VERSION ?? 'unknown',
        },
      });
      agentTakesSystemPrompt = advertisesSystemPrompt(result);
      return result;
    },
    newSession: async (params) => {
      correlation.clear();
      const result = await call('session/new', {
        cwd: params.cwd,
        mcpServers: params.mcpServers ?? [],
        // Appended, never replacing: the agent's own instructions are what make that tool itself.
        ...systemPromptParams(params.appendSystemPrompt),
      });
      const sessionId = typeof result.sessionId === 'string' ? result.sessionId : null;
      if (!sessionId) throw new Error('session/new response missing sessionId');
      return { sessionId, choices: readSessionChoices(result) };
    },
    prompt: async (sessionId, blocks) => {
      /*
       * A turn gets no time limit: an agent sweeping a codebase can take minutes, and the screen keeps saying
       * what is happening. The handshake and queries must answer promptly, so the ceiling applies to them.
       */
      const result = await call('session/prompt', { sessionId, prompt: blocks }, 0);
      return { stopReason: typeof result.stopReason === 'string' ? result.stopReason : undefined };
    },
    cancel: async (sessionId) => {
      correlation.clearSession(sessionId);
      write({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } });
    },
    listSessions: async (cwd) => {
      try {
        return readSessionSummaries(await call('session/list', { cwd }), cwd);
      } catch (error) {
        // An agent that offers no listing has no past conversations to show; any other failure is the caller's to word.
        if (error instanceof AcpRpcError && error.code === METHOD_NOT_FOUND) return [];
        throw error;
      }
    },
    loadSession: async (params) => {
      correlation.clear();
      const result = await call('session/load', {
        sessionId: params.sessionId,
        cwd: params.cwd,
        mcpServers: params.mcpServers ?? [],
        ...systemPromptParams(params.appendSystemPrompt),
      });
      // The calls it told again ran long ago: no later request is about one of them.
      correlation.clear();
      // Some adapters do not return `sessionId`, so the requested value is kept.
      const sessionId =
        typeof result.sessionId === 'string' ? result.sessionId : params.sessionId;
      return { sessionId, choices: readSessionChoices(result) };
    },
    setModel: async (sessionId, modelId) => {
      try {
        await call('session/set_model', { sessionId, modelId });
        return true;
      } catch {
        return false;
      }
    },
    setMode: async (sessionId, modeId) => {
      try {
        await call('session/set_mode', { sessionId, modeId });
        return true;
      } catch {
        return false;
      }
    },
    ingest,
    extendPendingDeadlines: () => {
      for (const [, waiting] of pending) waiting.extend();
    },
    dispose: () => {
      disposed = true;
      unsubscribe();
      for (const [, waiting] of pending) {
        waiting.reject(new Error('acp session closed'));
      }
      pending.clear();
      correlation.clear();
    },
  };
}

const TERMINAL_METHODS: ReadonlySet<string> = new Set([
  'terminal/create',
  'terminal/output',
  'terminal/wait_for_exit',
  'terminal/kill',
  'terminal/release',
]);

/** `agentCapabilities.sessionCapabilities.systemPrompt` in the `initialize` result. */
export function advertisesSystemPrompt(result: Record<string, unknown>): boolean {
  const agent = result.agentCapabilities;
  if (!agent || typeof agent !== 'object') return false;
  const session = (agent as Record<string, unknown>).sessionCapabilities;
  if (!session || typeof session !== 'object') return false;
  const systemPrompt = (session as Record<string, unknown>).systemPrompt;
  return systemPrompt !== undefined && systemPrompt !== null && systemPrompt !== false;
}
