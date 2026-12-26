/**
 * Line-delimited JSON-RPC ACP client; of what an agent sends it reads `session/request_permission`,
 * `$/cancel_request`, `session/update` and what the agent says of its own work (`turns/told-work.ts`).
 * Never pick `allow_always` for the user (it grants the directory); what goes without asking is decided in Rust.
 */

import type { HandTurn } from '@/shared/lib/agent-chat/tauri-acp';
import { atlasToolMode } from './permissions/atlas-tool-policy';
import {
  createMcpToolCorrelation,
  isMcpToolApproval,
  type CorrelatedMcpToolContext,
} from './permissions/mcp-tool-correlation';
import { cancelledOutcome, permissionOutcome, selectedOutcome } from './permissions/permission-answer';
import { toPermissionRequest, type AcpPermissionRequest } from './permissions/permission-request';
import { ASKS } from './permissions/request-verdict';
import { leastAsking, modeToldBy, readSessionChoices, type AcpSessionChoices } from './session-choices/acp-session-choices';
import { asRecord, textValue } from './adapter-json';
import { readSessionSummaries, type AcpSessionSummary } from './session-summaries';
import { readToldWork, TOLD_WORK_METHOD, type ToldWork } from './turns/told-work';
import type { HostedVerdict } from '@/shared/contract/acp';
import { deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';

export interface AcpTransport {
  /** `handTurn` comes with a prompt alone. */
  send(line: string, handTurn?: HandTurn): void | Promise<void>;
  subscribe(onLine: (line: string) => void): () => void;
}

/** Only the handshake and queries time out; a conversation turn (`prompt`) can take longer. */
const CALL_TIMEOUT_MS = 45_000;
/** A change of mode touches only the agent's own state, and writes may run unasked until it is answered. */
const MODE_ANSWER_MS = 5_000;

export interface AcpClientHandlers {
  onUpdate?: (update: Record<string, unknown>, context: { sessionId: string | null }) => void;
  /**
   * Reports a read allowed without asking the screen: that path skips `askUser`, where unattended rounds
   * record their standing scope, so without this a pass can finish with a ledger that says it reached no vault tool.
   */
  onAutoAllowed?: (request: AcpPermissionRequest) => void;
  /** The agent tells each change of mode before it answers the call for it, so its answer alone confirms none. */
  tellsModeChanges?: boolean;
  /** The vault MCP server wired into the session: only its read tools are auto-allowed; omitted, the classification is off. */
  vaultMcpServerName?: string;
  /** Rust's rule on the request (`requestVerdict`). Only a read of the open folder is answered here by it. */
  verdict: (request: AcpPermissionRequest) => Promise<HostedVerdict>;
  /** The chosen `optionId`, or null for a rejection. With no screen or no answer, rejection is the default: an unasked question counted as allowed is no gate. `withdrawn` aborts when the agent takes the question back; no answer is sent then. */
  askUser: (request: AcpPermissionRequest, withdrawn: AbortSignal) => Promise<string | null>;
  /**
   * True once the screen asked the agent to cancel the turn, which a stop does too. Every request arriving
   * after that, before any automatic allow, and every one still waiting for an answer gets the `cancelled`
   * outcome, as the protocol requires of a client that sent `session/cancel`.
   */
  cancelRequested?: () => boolean;
  /** A request was refused because nothing said what it would change; the person saw no card for it. */
  onUnstatedChangeRefused?: () => void;
  onProtocolNotice?: (message: string) => void;
  /** What the agent says of its own work, where the session asked for it (`withToldWork`). */
  onToldWork?: (told: ToldWork, sessionId: string | null) => void;
}

interface PendingCall {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  extend: () => void;
}


const METHOD_NOT_FOUND = -32601;

/** An agent's own id as it came: `7` and `"7"` are two requests. */
const requestKey = (id: unknown) => JSON.stringify(id);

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
    /** Sent as `session/new`'s `_meta`, beside the system prompt's when that travels there too. */
    meta?: Record<string, unknown> | null;
  }): Promise<{ sessionId: string; choices: AcpSessionChoices }>;
  prompt(sessionId: string, blocks: unknown[], handTurn?: HandTurn): Promise<{ stopReason?: string }>;
  cancel(sessionId: string): Promise<void>;
  /** `[]` when the agent offers no listing; rejects when it offers one and the read failed. */
  listSessions(cwd: string): Promise<AcpSessionSummary[]>;
  loadSession(params: {
    sessionId: string;
    cwd: string;
    mcpServers?: unknown[];
    appendSystemPrompt?: string;
    /** As on `newSession`: the adapter reads it again for the conversation it reopens. */
    meta?: Record<string, unknown> | null;
  }): Promise<{ sessionId: string; choices: AcpSessionChoices }>;
  /** Some adapters do not offer this (claude's `session/set_model` is "no such method"), so failure is swallowed and false returned. */
  setModel(sessionId: string, modelId: string): Promise<boolean>;
  /** True once the agent is known to be in the mode; without an answer in time it is not. */
  setMode(sessionId: string, modeId: string): Promise<boolean>;
  /** The mode the conversation is known to be in; null when the agent stated none. */
  modeOf(sessionId: string): string | null;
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
  /** The agent's questions that wait for an answer, to be aborted when it takes one back. */
  const openQuestions = new Map<string, AbortController>();
  /** By conversation, the mode the agent stated last, numbered so that a call sees what came during it. */
  const knownModes = new Map<string, { modeId: string; order: number }>();
  const offeredModes = new Map<string, AcpSessionChoices>();
  let modeWords = 0;
  const noteMode = (sessionId: string | null, modeId: string | null) => {
    if (sessionId !== null && modeId !== null) knownModes.set(sessionId, { modeId, order: ++modeWords });
  };
  const wordSince = (sessionId: string, order: number) => {
    const known = knownModes.get(sessionId);
    return known && known.order > order ? known.modeId : null;
  };
  /** The answer that opened a conversation, with a mode it told while opening counted in. */
  const openedAs = (sessionId: string, result: Record<string, unknown>, since: number) => {
    const read = readSessionChoices(result);
    const choices = { ...read, currentModeId: leastAsking(read, [read.currentModeId, wordSince(sessionId, since)]) };
    offeredModes.set(sessionId, choices);
    noteMode(sessionId, choices.currentModeId);
    return { sessionId, choices };
  };
  let disposed = false;

  // Failures are reported, not dropped: `void` would not catch a rejection after the adapter died.
  const send = (payload: unknown, handTurn?: HandTurn): Promise<void> => {
    try {
      // A synchronous transport records the line in the same tick; the local bridge's request/response ordering relies on it.
      return Promise.resolve(transport.send(JSON.stringify(payload), handTurn));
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
    handTurn?: HandTurn,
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
      void send({ jsonrpc: '2.0', id, method, params }, handTurn).catch((error: unknown) => {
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
    const question = new AbortController();
    openQuestions.set(requestKey(id), question);
    try {
      await answerQuestion(id, params, correlatedMcpTool, question.signal);
    } finally {
      if (openQuestions.get(requestKey(id)) === question) openQuestions.delete(requestKey(id));
    }
  };

  const answerQuestion = async (
    id: unknown,
    params: Record<string, unknown>,
    correlatedMcpTool: CorrelatedMcpToolContext | null,
    withdrawn: AbortSignal,
  ) => {
    const request = toPermissionRequest(params, correlatedMcpTool, id);
    if (handlers.cancelRequested?.()) {
      write({ jsonrpc: '2.0', id, result: cancelledOutcome() });
      return;
    }

    const isOntologyWrite = atlasToolMode(request.toolName, handlers.vaultMcpServerName ?? '') === 'write';
    const asked: AcpPermissionRequest = isOntologyWrite ? { ...request, reviewKind: 'ontology-write' } : request;
    /*
     * Answer even when the check fails: a rejected IPC would leave the request unanswered.
     * Undecidable falls through to asking.
     */
    let verdict = ASKS;
    try {
      verdict = await handlers.verdict(asked);
    } catch (error) {
      handlers.onProtocolNotice?.(`verdict-failed: ${String(error)}`);
    }
    if (withdrawn.aborted) return;
    if (handlers.cancelRequested?.()) {
      write({ jsonrpc: '2.0', id, result: cancelledOutcome() });
      return;
    }
    // Never `allow_always`: that grants the folder. A look into the code folder waits for its turn,
    // since a round may refuse what lies outside the vault.
    const allowOnce = request.options.find((option) => option.kind === 'allow_once');
    if (allowOnce && verdict.kind === 'reads' && verdict.place === 'open-folder') {
      handlers.onAutoAllowed?.(request);
      write({ jsonrpc: '2.0', id, result: selectedOutcome(allowOnce.optionId) });
      return;
    }

    // An Atlas write, any non-read tool, access outside the vault, or an unknown path: ask the person.
    let chosen: string | null = null;
    try {
      chosen = await handlers.askUser(asked, withdrawn);
    } catch {
      chosen = null; // a failure while asking is a rejection
    }
    if (withdrawn.aborted) return;

    if (handlers.cancelRequested?.()) {
      write({ jsonrpc: '2.0', id, result: cancelledOutcome() });
      return;
    }
    write({ jsonrpc: '2.0', id, result: permissionOutcome(request.options, chosen) });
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
            // Answered before anything is told, so no failing listener can leave the request open.
            write({ jsonrpc: '2.0', id: message.id, result: cancelledOutcome() });
            try {
              handlers.onProtocolNotice?.('permission-context-missing:mcp-tool-approval');
              // After Stop every request is refused anyway, so the missing description is not the reason.
              if (!handlers.cancelRequested?.()) handlers.onUnstatedChangeRefused?.();
            } catch (error) {
              console.warn('[acp] a refused request could not be told to the person', error);
            }
            return;
          }
          void answerPermission(message.id, params, correlatedMcpTool);
          return;
        }
        void answerPermission(message.id, params);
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
        const told = textValue(params.sessionId);
        noteMode(told, modeToldBy(update, offeredModes.get(told ?? '') ?? { modes: [], unverifiedModeIds: [] }));
        handlers.onUpdate?.(update, { sessionId: textValue(params.sessionId) });
      } else if (method === '$/cancel_request') {
        openQuestions.get(requestKey(asRecord(message.params).requestId))?.abort();
      } else if (method === TOLD_WORK_METHOD) {
        const params = asRecord(message.params);
        const told = readToldWork(asRecord(params.message));
        if (told) handlers.onToldWork?.(told, textValue(params.sessionId));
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
  /** Appended, never replacing: the agent's own instructions are what make that tool itself. A caller's `_meta` travels beside the prompt's. */
  const promptAndMeta = (append: string | undefined, extra: Record<string, unknown> | null | undefined) => {
    const prompt: { _meta?: Record<string, unknown> } = systemPromptParams(append);
    const meta = extra ? { ...prompt._meta, ...extra } : prompt._meta;
    return { ...prompt, ...(meta ? { _meta: meta } : {}) };
  };

  return {
    initialize: async () => {
      const result = await call('initialize', {
        protocolVersion: 1,
        // File and terminal capabilities are not declared; undeclared means "unsupported" (the ACP initialization convention).
        clientCapabilities: {},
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
      const since = modeWords;
      const result = await call('session/new', {
        cwd: params.cwd,
        mcpServers: params.mcpServers ?? [],
        ...promptAndMeta(params.appendSystemPrompt, params.meta),
      });
      const sessionId = typeof result.sessionId === 'string' ? result.sessionId : null;
      if (!sessionId) throw new Error('session/new response missing sessionId');
      return openedAs(sessionId, result, since);
    },
    prompt: async (sessionId, blocks, handTurn) => {
      /*
       * A turn gets no time limit: an agent sweeping a codebase can take minutes, and the screen keeps saying
       * what is happening. The handshake and queries must answer promptly, so the ceiling applies to them.
       */
      const result = await call('session/prompt', { sessionId, prompt: blocks }, 0, handTurn);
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
      const since = modeWords;
      const result = await call('session/load', {
        sessionId: params.sessionId,
        cwd: params.cwd,
        mcpServers: params.mcpServers ?? [],
        ...promptAndMeta(params.appendSystemPrompt, params.meta),
      });
      // The calls it told again ran long ago: no later request is about one of them.
      correlation.clear();
      // Some adapters do not return `sessionId`, so the requested value is kept.
      const sessionId =
        typeof result.sessionId === 'string' ? result.sessionId : params.sessionId;
      return openedAs(sessionId, result, since);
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
      const since = modeWords;
      const wasInIt = knownModes.get(sessionId)?.modeId === modeId;
      try {
        await call('session/set_mode', { sessionId, modeId }, MODE_ANSWER_MS);
      } catch (error) {
        // Refusing to change to the mode it is already in is no failure.
        return error instanceof AcpRpcError && knownModes.get(sessionId)?.modeId === modeId;
      }
      const told = wordSince(sessionId, since);
      if (told !== null || wasInIt) return knownModes.get(sessionId)?.modeId === modeId;
      if (handlers.tellsModeChanges) return false;
      noteMode(sessionId, modeId);
      return true;
    },
    modeOf: (sessionId) => knownModes.get(sessionId)?.modeId ?? null,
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

/** `agentCapabilities.sessionCapabilities.systemPrompt` in the `initialize` result. */
export function advertisesSystemPrompt(result: Record<string, unknown>): boolean {
  const agent = result.agentCapabilities;
  if (!agent || typeof agent !== 'object') return false;
  const session = (agent as Record<string, unknown>).sessionCapabilities;
  if (!session || typeof session !== 'object') return false;
  const systemPrompt = (session as Record<string, unknown>).systemPrompt;
  return systemPrompt !== undefined && systemPrompt !== null && systemPrompt !== false;
}
