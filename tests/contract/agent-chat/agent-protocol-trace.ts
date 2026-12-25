import { Buffer } from 'node:buffer';

import { AcpRpcError, advertisesSystemPrompt, createAcpClient, type AcpClient } from '../../../src/features/acp-session/model/acp-client';
import { readReportedPlan } from '../../../src/features/acp-session/model/investigation/reported-plan';
import type { AcpPermissionRequest } from '../../../src/features/acp-session/model/permissions/permission-request';
import { readSlashCommands } from '../../../src/features/acp-session/model/session-choices/slash-commands';
import { createSessionReplay, isToldUpdate } from '../../../src/features/acp-session/model/session-updates/session-replay';
import type { AcpEvent } from '../../../src/features/acp-session/model/conversation/acp-events';
import { ASKS } from '../../../src/features/acp-session/model/permissions/request-verdict';
import type { HostedVerdict } from '../../../src/shared/contract/agents';
import { readUsageUpdate } from '../../../src/features/acp-session/model/session-updates/usage-update';

export type Json = Record<string, unknown>;

/** The app's reader drops a longer line before the page sees it (`MAX_LINE_BYTES`, `agent_process.rs`). */
export const LONGEST_LINE_BYTES = 16 * 1024 * 1024;

/** A golden writes a long run of one letter as `{{x*N}}`. */
const expanded = (line: string) => line.replace(/\{\{(.)\*(\d+)\}\}/gu, (_run, letter: string, count: string) => letter.repeat(Number(count)));

/** The build's version, which would change every golden at each release. */
const VERSION = JSON.stringify(import.meta.env.ATLAS_PUBLIC_RELEASE_VERSION ?? 'unknown');
const withoutVersion = (line: string) => line.replace(`"version":${VERSION}`, '"version":"0.0.0"');

const settled = () => new Promise<void>((resolve) => { setImmediate(resolve); });

function rowOf(update: Json): Json {
  const blank: AcpEvent[] = update.sessionUpdate === 'tool_call_update'
    ? [{ kind: 'tool', id: String(update.toolCallId), title: '', toolKind: '', status: '' }]
    : [];
  if (!createSessionReplay('', false).tell(blank, update)) return {};
  const row = blank[0]!;
  if (row.kind !== 'tool') return { text: 'text' in row ? row.text : null };
  const { id, title, toolKind, status, locations, rawInput, rawOutput } = row;
  return { toolCallId: id, title, toolKind, status, locations, rawInput, rawOutput };
}

function readingOf(update: Json, sessionId: string | null): Json {
  const kind = update.sessionUpdate;
  if (isToldUpdate(kind)) return rowOf(update);
  if (kind === 'available_commands_update') return { commands: readSlashCommands(update) };
  if (kind === 'plan') return { plan: readReportedPlan(null, update.entries) };
  if (kind === 'usage_update') {
    const usage = readUsageUpdate(update, sessionId ?? '');
    return { context: usage?.context, cost: usage?.cost };
  }
  if (kind === 'current_mode_update') return { modeId: update.currentModeId };
  return {};
}

/**
 * One conversation of the page's own client, written down: `> ` a line it sent, `< ` a line the agent
 * sent, `= ` what the client made of the agent's lines so far.
 */
export class Trace {
  readonly written: string[] = [];
  readonly client: AcpClient;
  /** What the person answers a card: an option's id, or null to refuse. */
  choice: string | null = null;
  cancelRequested = false;
  /** What Rust's rule says of a request. */
  verdict: HostedVerdict = ASKS;
  /** What the agent does with a line it receives. */
  agentHears: (line: string) => void = () => {};
  private hear: (line: string) => void = () => {};
  private held: Promise<void> | null = null;
  private release: () => void = () => {};

  constructor(vaultMcpServerName?: string) {
    this.client = createAcpClient(
      {
        send: (line) => {
          this.written.push(`> ${withoutVersion(line)}`);
          setImmediate(() => this.agentHears(line));
        },
        subscribe: (onLine) => {
          this.hear = onLine;
          return () => {};
        },
      },
      {
        vaultMcpServerName,
        verdict: () => Promise.resolve(this.verdict),
        onAutoAllowed: (request) => this.readAsk('allowed', request),
        cancelRequested: () => this.cancelRequested,
        onUpdate: (update, { sessionId }) => this.read({ update: update.sessionUpdate ?? null, sessionId, ...readingOf(update, sessionId) }),
        onProtocolNotice: (message) => this.read(message.startsWith('unparsable:') ? { notice: 'unparsable' } : { notice: message }),
        askUser: async (request) => {
          this.readAsk('ask', request);
          await this.held;
          return this.choice;
        },
      },
    );
  }

  /** The card stays open until `answerCard`. */
  holdCard() {
    this.held = new Promise((resolve) => { this.release = resolve; });
  }

  async answerCard(choice: string | null) {
    this.choice = choice;
    this.release();
    this.held = null;
    await this.settle();
  }

  async say(line: string | Json) {
    this.said(typeof line === 'string' ? line : JSON.stringify(line));
    await this.settle();
  }

  said(line: string) {
    this.written.push(`< ${line}`);
    const whole = expanded(line);
    if (Buffer.byteLength(whole) <= LONGEST_LINE_BYTES) this.hear(whole);
  }

  /** Runs one call of the client to its end and writes down what the page has of it. */
  async call(name: string, run: (client: AcpClient) => Promise<unknown>) {
    let answer: Json;
    try {
      const result = await run(this.client);
      answer = name === 'initialize' ? { takesSystemPrompt: advertisesSystemPrompt(result as Json) } : { result };
    } catch (error) {
      if (!(error instanceof AcpRpcError)) throw error;
      answer = { error: JSON.parse(error.message) as unknown };
    }
    this.read({ answer: name, ...answer });
  }

  async settle() {
    for (let turn = 0; turn < 6; turn += 1) await settled();
  }

  text() {
    return `${this.written.join('\n')}\n`;
  }

  private read(reading: Json) {
    this.written.push(`= ${JSON.stringify(reading)}`);
  }

  /** `allowed` is an Allow the page gave without asking; `ask` a card, with all the page decided it on. */
  private readAsk(outcome: 'ask' | 'allowed', { requestId, ...request }: AcpPermissionRequest) {
    const { sessionId, title, toolCallId, toolName, toolKind, statedPaths, rawInput, options, reviewKind, writerCorrelation } = request;
    this.read({ [outcome]: requestId, sessionId, title, toolCallId, toolName, toolKind, statedPaths, rawInput, options, reviewKind, writerCorrelation });
  }
}
