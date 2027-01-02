import type { Page } from "@playwright/test";

import type {
  Ended,
  FailedBy,
  Field,
  FixCommands,
  HandOfTalk,
  GivenAnswer,
  LeftRunning,
  LineBody,
  ListedTalk,
  OpenAsk,
  StepState,
  TalkChange,
  TalkModelsOffered,
  TalkOpenInput,
  TalkSent,
  TalksOf,
  TalkTurn,
  TalkView,
  TurnUndo,
  WhyNoUndo,
  Wanted,
  Written,
} from "../../src/shared/contract/task-asks";
import { askOf, did, lineOf, saidOf, talkOf, turnOf } from "../../src/shared/lib/agent-chat/talk/talk.fixture";
import { taken } from "../../src/shared/lib/agent-chat/talk/talk-view";
import type { ActFakes, OperationFakes, StreamFakes } from "../helpers/fake-operations";
import { fakeOperations } from "./fake-operations";

/** One use of a tool as a spec tells it; a second one of the same id says how it goes on. */
export interface AgentToolCall {
  toolCallId: string;
  title: string;
  kind: string;
  status: "pending" | "in_progress" | "completed" | "failed";
  rawInput: Record<string, unknown>;
  /** What it gave back. */
  returned?: string;
}

/** What the page did to the agents, in order. */
export type AgentCall =
  | { method: "opened"; params: TalkOpenInput }
  | { method: "asked"; params: { conversation: string; text: string } }
  | { method: "answered"; params: { ask: string; answer: GivenAnswer } }
  | { method: "stopped" | "ended"; params: { terminal: string } };

export interface AgentTalksOptions {
  /** Why no terminal opens, by the code Rust refuses with, asked anew at each opening. */
  refuses?: (opening: TalkOpenInput) => string | undefined;
  /** Holds an agent before it takes up the message it was opened with, as while its program starts. */
  starts?: () => Promise<unknown>;
  /** Whether an agent on a fix stands in a sandbox. */
  fixCommands?: FixCommands;
  /** What an agent has of the hand. Unset, each that may have it is given it. */
  hand?: HandOfTalk;
  /** What the agent does with a message it takes up; nothing, and its turn goes on until the spec ends it. */
  onAsked?: (talk: AgentTalk, text: string) => void;
  /** Whether a Stop reaches it. */
  hearsStop?: () => boolean;
  /** What Codex tells of the models of its account; it says nothing where this is left out. */
  models?: TalkModelsOffered;
  /** The person's own commands, as Claude Code wrote them down. */
  commands?: { name: string; what: string }[];
  leftRunning?: () => LeftRunning;
  /** Conversations of before, the newest first. */
  past?: readonly PastTalk[];
  /** Holds what was said in a conversation of before, as while its file is read. */
  reads?: () => Promise<unknown>;
  /** Whether each turn's writes can be undone. */
  undo?: "ready" | WhyNoUndo;
}

export interface PastTalk {
  id: string;
  folder: string;
  title: string;
  lastAt?: string;
  program?: TalkOpenInput["program"];
  lines?: readonly LineBody[];
}

const STATE = { pending: "runs", in_progress: "runs", completed: "done", failed: "failed" } as const satisfies Record<AgentToolCall["status"], StepState>;
const TOOL: Readonly<Record<string, string>> = { edit: "Edit", execute: "Bash", read: "Read", search: "Grep" };
const DOES = { edit: "change", execute: "run", read: "read", search: "search" } as const;
const FILE_KEYS = ["file_path", "path", "relative_path"];

const wordsOf = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));
const fieldsOf = (input: Record<string, unknown>): Field[] => Object.entries(input).map(([name, value]) => ({ name, value: wordsOf(value) }));

/** A call to an MCP server is given either as its bare arguments or under the server's name. */
const argumentsOf = ({ rawInput }: AgentToolCall): Record<string, unknown> =>
  typeof rawInput.arguments === "object" && rawInput.arguments !== null ? (rawInput.arguments as Record<string, unknown>) : rawInput;

/** One conversation in a terminal: Rust's side of it, which outlives the page that reads it. */
export class AgentTalk {
  view: TalkView = talkOf({ hears: "not-yet" });
  readonly readers = new Set<(change: TalkChange) => void>();
  private waiting: string[] = [];
  readonly given = new Map<string, Wanted>();
  readonly returned = new Map<string, string>();
  private readonly answerHeard = new Map<string, (isAllowed: boolean) => unknown>();
  private turns = 0;
  private lines = 0;
  private streaming = 0;

  readonly terminal: string;
  readonly opening: TalkOpenInput;
  readonly id: string;
  private readonly host: AgentTalks;

  constructor(terminal: string, opening: TalkOpenInput, id: string, host: AgentTalks) {
    this.terminal = terminal;
    this.opening = opening;
    this.id = id;
    this.host = host;
  }

  tell(...changes: TalkChange[]): void {
    for (const change of changes) {
      this.view = taken(this.view, change);
      for (const reader of this.readers) reader(change);
    }
  }

  get isWorking(): boolean { return this.view.stands === "works" || this.view.stands === "asks"; }

  private get turn(): TalkTurn | null { return this.view.turns.at(-1) ?? null; }

  /** A message at rest begins a turn; one while it works waits for the end of that turn. */
  takes(text: string, written: Written): void {
    this.host.calls.push({ method: "asked", params: { conversation: this.id, text } });
    if (this.isWorking) {
      this.waiting.push(text);
      this.person(text, written, null);
      return;
    }
    this.begins();
    this.person(text, written, this.turn!.id);
    this.host.onAsked(this, text);
  }

  /** A turn that nobody asked for now, as when a command it left has ended. */
  begins(): void {
    this.turns += 1;
    const turn = turnOf(`${this.terminal}-turn-${this.turns}`, { startedAt: new Date().toISOString(), undo: this.host.takesUndo() });
    this.tell({ kind: "heard", hears: "yes", lastHeardAt: null }, { kind: "turned", turn }, { kind: "stands", stands: "works" });
  }

  private person(text: string, written: Written, turn: string | null): void {
    this.lines += 1;
    this.tell({ kind: "added", before: null, line: { ...lineOf(`${this.terminal}-person-${this.lines}`, { kind: "person", text, added: null, written }, turn), saidAt: new Date().toISOString() } });
  }

  add(id: string, body: LineBody): void {
    this.tell({ kind: "added", before: null, line: { ...lineOf(`${this.terminal}-${id}`, body, this.turn?.id ?? null), saidAt: new Date().toISOString() } });
  }

  says(text: string): void {
    this.lines += 1;
    this.add(`words-${this.lines}`, saidOf(text));
  }

  step(id: string): string { return `${this.terminal}-${id}`; }

  became(id: string, state: StepState): void {
    this.tell({ kind: "step-became", id: this.step(id), state, startedAt: null, endedAt: state === "runs" ? null : new Date().toISOString(), returned: "nothing" });
  }

  tool(call: AgentToolCall): void {
    const state = STATE[call.status];
    if (call.returned !== undefined) this.returned.set(this.step(call.toolCallId), call.returned);
    const isKnown = this.view.lines.some(({ id }) => id === this.step(call.toolCallId));
    if (isKnown) return this.became(call.toolCallId, state);
    const isMcp = call.title.startsWith("mcp__");
    this.given.set(this.step(call.toolCallId), this.wantedOf(call));
    const input = argumentsOf(call);
    const files = FILE_KEYS.flatMap((key) => (typeof input[key] === "string" ? [this.fromFolder(input[key])] : []));
    this.add(call.toolCallId, did({
      tool: isMcp ? call.title : TOOL[call.kind] ?? call.title,
      isAtlas: call.title.startsWith("mcp__atlas-vault__"),
      does: isMcp ? "other" : DOES[call.kind as keyof typeof DOES] ?? "other",
      files,
      command: typeof input.command === "string" ? input.command : null,
      description: typeof input.slug === "string" ? input.slug : null,
    }, state));
  }

  private fromFolder(path: string): string {
    return path.startsWith(`${this.opening.folder}/`) ? path.slice(this.opening.folder.length + 1) : path;
  }

  private wantedOf(call: AgentToolCall): Wanted {
    const input = argumentsOf(call);
    if (call.title.startsWith("mcp__")) return { kind: "tool", name: call.title, fields: fieldsOf(input) };
    const { file_path: file, content, command, old_string: before, new_string: after, ...others } = input;
    const rest = fieldsOf(others);
    if (typeof command === "string") return { kind: "command", command, description: null, inBackground: input.run_in_background === true, limitMs: null, others: rest };
    if (typeof before === "string") return { kind: "edit", file: this.fromFolder(String(file)), before, after: String(after), everywhere: false, others: rest };
    if (typeof content === "string") return { kind: "write", file: this.fromFolder(String(file)), text: content, others: rest };
    return { kind: "tool", name: TOOL[call.kind] ?? call.title, fields: fieldsOf(input) };
  }

  /** Asks the person before a step it tells with the same call. */
  ask(call: AgentToolCall, id = `ask-${this.host.nextAsk()}`): string {
    this.tool({ ...call, status: "pending" });
    this.asks(id, this.wantedOf(call), { step: this.step(call.toolCallId), isAtlas: call.title.startsWith("mcp__atlas-vault__") });
    return id;
  }

  asks(id: string, what: Wanted, patch: Partial<OpenAsk> = {}): void {
    this.tell({ kind: "asked", ask: askOf(id, what, { askedAt: new Date().toISOString(), ...patch }) }, { kind: "stands", stands: "asks" });
  }

  answered(ask: string, given: GivenAnswer): "done" | "gone" {
    const asked = this.view.asks.find(({ id }) => id === ask);
    if (!asked) return "gone";
    this.tell({ kind: "ask-over", id: ask }, { kind: "stands", stands: "works" });
    if (given.kind === "refuse" && asked.step !== null) this.tell({ kind: "step-became", id: asked.step, state: "refused", startedAt: null, endedAt: new Date().toISOString(), returned: "nothing" });
    void this.answerHeard.get(ask)?.(given.kind !== "refuse");
    return "done";
  }

  /** What the agent does once the person answered `ask`. */
  whenAnswered(ask: string, does: (isAllowed: boolean) => unknown): void { this.answerHeard.set(ask, does); }

  /** Words that grow on a wall-clock schedule, as they are heard; a reader that falls behind gets the backlog at once. */
  stream(chunks: readonly string[], perSecond: number, endTurn: boolean): void {
    if (!this.isWorking || chunks.length === 0) return;
    const progress = { emitted: 0, total: chunks.length };
    this.host.streamed = progress;
    this.lines += 1;
    const id = `words-${this.lines}`;
    const mine = (this.streaming += 1);
    const startedAt = performance.now();
    const next = () => {
      if (!this.isWorking || this.streaming !== mine) return;
      const due = Math.min(chunks.length, Math.max(progress.emitted + 1, Math.floor(((performance.now() - startedAt) * perSecond) / 1000)));
      for (; progress.emitted < due; progress.emitted += 1) {
        const text = chunks[progress.emitted]!;
        if (progress.emitted === 0) this.add(id, { kind: "words", text, shown: null, told: null, heard: { kind: "growing" } });
        else this.tell({ kind: "grew", id: this.step(id), text });
      }
      if (progress.emitted < chunks.length) setTimeout(next, Math.max(0, startedAt + (progress.emitted * 1000) / perSecond - performance.now()));
      else if (endTurn) {
        const line = this.view.lines.find((each) => each.id === this.step(id))!;
        this.tell({ kind: "became", line: { ...line, body: saidOf(chunks.join("")) } });
        this.ends();
      }
    };
    next();
  }

  answers(text: string): void {
    if (!this.isWorking) return;
    this.says(text);
    this.ends();
  }

  fails(by: FailedBy): void { this.ends({ kind: "failed", by }); }

  ends(ended: Ended = { kind: "whole" }): void {
    if (!this.isWorking) return;
    for (const { id } of this.view.asks) this.tell({ kind: "ask-over", id });
    if (ended.kind === "stopped") {
      for (const { id, body } of this.view.lines) if (body.kind === "step" && body.state === "runs") this.tell({ kind: "step-became", id, state: "stopped", startedAt: null, endedAt: null, returned: "nothing" });
    }
    const stands = ended.kind === "failed" ? "failed" : ended.kind === "stopped" ? "stopped" : "answered";
    this.tell({ kind: "turned", turn: { ...this.turn!, endedAt: new Date().toISOString(), ended } }, { kind: "stands", stands });
    if (this.waiting.length === 0) return;
    const taken = this.waiting;
    this.waiting = [];
    this.begins();
    for (const line of this.view.lines) if (line.body.kind === "person" && line.turn === null) this.tell({ kind: "became", line: { ...line, turn: this.turn!.id } });
    this.host.onAsked(this, taken.join("\n\n"));
  }

  /** Its program ends, by itself or with its terminal. */
  leaves(): void {
    this.waiting = [];
    this.tell({ kind: "stands", stands: "ended" });
  }
}

const refused = (code: string) => ({ code, class: "changed", retry: { kind: "never" } });

/**
 * The person's own agents in terminals of Atlas, as far as the page hears of them. They live in the
 * test's process, as Rust holds them below the page: a reload or another screen ends none.
 */
export class AgentTalks {
  readonly calls: AgentCall[] = [];
  /** Every conversation there is, the oldest first. */
  readonly talks: AgentTalk[] = [];
  /** How far the last stream of words is. */
  streamed = { emitted: 0, total: 0 };
  readonly onAsked: (talk: AgentTalk, text: string) => void;
  /** The number of the last turn whose writes can be undone. */
  turnsKept = 0;
  private asksMade = 0;
  private terminals = 0;
  private listed = new Map<string, ListedTalk>();

  private readonly options: AgentTalksOptions;

  constructor(options: AgentTalksOptions = {}) {
    this.options = options;
    this.onAsked = options.onAsked ?? (() => {});
    for (const { id, folder, title, lastAt, program = "claude-code", lines = [] } of [...(options.past ?? [])].reverse()) {
      const talk = this.adds({ ...EARLIER, id, folder, message: title, program }, `earlier-${id}`, id);
      const at = lastAt ?? new Date().toISOString();
      talk.view = talkOf({ hears: "yes", stands: "ended", turns: [turnOf(`${id}-turn`, { startedAt: at, endedAt: at, ended: { kind: "whole" } })], lines: lines.map((body, index) => ({ ...lineOf(`${id}-${index}`, body, `${id}-turn`), saidAt: at })) });
      this.listed.set(id, { ...this.listed.get(id)!, startedAt: at, lastAt: at });
    }
  }

  takesUndo(): TurnUndo {
    const { undo = "ready" } = this.options;
    return undo === "ready" ? { kind: "ready", turn: String((this.turnsKept += 1)) } : { kind: "not-ready", why: undo };
  }

  nextAsk(): number { return (this.asksMade += 1); }

  /** The one that was opened or shown last. */
  get now(): AgentTalk {
    const talk = this.talks.findLast(({ view }) => view.stands !== "ended") ?? this.talks.at(-1);
    if (!talk) throw new Error("no agent was opened");
    return talk;
  }

  /** Resolves once an agent was told something: a page says that it waits before its terminal has opened. */
  async told(): Promise<void> {
    for (let waited = 0; waited < 10_000 && !this.talks.some(({ view }) => view.stands !== "ended" && view.turns.length > 0); waited += 20) await new Promise((resolve) => setTimeout(resolve, 20));
  }

  /** The one that works, whichever it is. */
  get working(): AgentTalk | undefined { return this.talks.findLast((talk) => talk.isWorking); }

  /** What the agents were asked, in order. */
  get asked(): string[] { return this.calls.flatMap((call) => (call.method === "asked" ? [call.params.text] : [])); }

  count(method: AgentCall["method"]): number { return this.calls.filter((call) => call.method === method).length; }

  private adds(opening: TalkOpenInput, terminal: string, id: string): AgentTalk {
    const talk = new AgentTalk(terminal, opening, id, this);
    this.talks.push(talk);
    const at = new Date().toISOString();
    const before = this.listed.get(id);
    this.listed.delete(id);
    this.listed.set(id, { id, program: opening.program, terminal, runs: true, words: before?.words ?? opening.message ?? "", panel: opening.panel, keepsAsking: opening.keepsAsking, startedAt: before?.startedAt ?? at, lastAt: at, goesOn: "may-go-on", plans: null, isKept: true });
    return talk;
  }

  private opens(opening: TalkOpenInput): AgentTalk {
    this.terminals += 1;
    const { conversation } = opening;
    const id = conversation.kind === "goes-on" ? conversation.opened : opening.id;
    const before = this.talks.findLast((talk) => talk.id === id);
    const talk = this.adds(opening, `terminal-${this.terminals}`, id);
    if (before) {
      talk.view = { ...before.view, stands: "no-turn", asks: [] };
      for (const [step, given] of before.given) talk.given.set(step, given);
    }
    const { message } = opening;
    if (message === null) talk.view = { ...talk.view, hears: "yes" };
    if (!message) return talk;
    // The program has yet to start in the terminal.
    const begins = () => { if (talk.view.stands !== "ended") talk.takes(message, "at-the-start"); };
    if (this.options.starts) void this.options.starts().then(begins);
    else setTimeout(begins);
    return talk;
  }

  private at(terminal: string): AgentTalk | undefined { return this.talks.find((talk) => talk.terminal === terminal); }

  private list({ folder, fix = null }: TalksOf): ListedTalk[] {
    const isHere = ({ opening }: AgentTalk) => opening.folder === folder && (opening.run.kind === "on-a-fix" ? opening.run.fix : null) === fix;
    return [...this.listed.values()].reverse().flatMap((row) => {
      const talk = this.talks.findLast(({ id }) => id === row.id)!;
      return isHere(talk) ? [{ ...row, runs: talk.view.stands !== "ended" }] : [];
    });
  }

  fakes(): OperationFakes & ActFakes & StreamFakes {
    let opening: TalkOpenInput;
    let sending: { terminal: string; text: string };
    let stopping = "";
    let holding = "";
    let answer: { ask: string; answer: GivenAnswer };
    const notDone = (code: string) => [{ kind: "not-done" as const, failure: refused(code) as never }];
    return {
      talk_open: {
        offer: (input) => { opening = input; return { shown: null }; },
        press: () => {
          const why = this.options.refuses?.(opening);
          if (why !== undefined) return notDone(why);
          this.calls.push({ method: "opened", params: opening });
          return [{ kind: "done", did: { terminal: this.opens(opening).terminal, atlasServer: null, fixCommands: opening.run.kind === "on-a-fix" ? this.options.fixCommands ?? "each-asks" : null, hand: this.options.hand ?? { kind: opening.mayHaveHand ? "given" : "none" }, standsIn: null } }];
        },
      },
      talk_send: {
        offer: ({ terminal, text }) => { sending = { terminal, text }; return { shown: null }; },
        press: () => {
          const talk = this.at(sending.terminal);
          if (!talk || talk.view.stands === "ended") return notDone("talk-send-agent-gone");
          talk.takes(sending.text, "here");
          return [{ kind: "done", did: { kind: "entered" } satisfies TalkSent }];
        },
      },
      talk_stop: {
        offer: ({ terminal }) => { stopping = terminal; return { shown: null }; },
        press: () => {
          this.calls.push({ method: "stopped", params: { terminal: stopping } });
          if (this.options.hearsStop?.() ?? true) this.at(stopping)?.ends({ kind: "stopped" });
          return [{ kind: "done", did: null }];
        },
      },
      talk_hold: {
        offer: ({ terminal }) => { holding = terminal; return { shown: null }; },
        press: () => (this.at(holding) ? [{ kind: "done", did: { kind: "now" } }] : notDone("talk-hold-no-talk")),
      },
      task_ask_answer: {
        offer: (input) => { answer = input; return { shown: null }; },
        press: () => {
          this.calls.push({ method: "answered", params: answer });
          return this.talks.some((talk) => talk.answered(answer.ask, answer.answer) === "done") ? [{ kind: "done", did: null }] : notDone("task-ask-not-waiting");
        },
      },
      talk_models: () => this.options.models ?? { refused: refused("talk-models-not-told") as never },
      talk_commands: () => ({ commands: this.options.commands ?? [] }),
      talk_account: () => ({ account: null }),
      talk_words_shown: ({ texts }) => ({ shown: texts.map(() => null) }),
      panel_talks: (of) => ({ talks: this.list(of), unreadable: 0 }),
      panel_talk: async ({ id }) => {
        await this.options.reads?.();
        const talk = this.talks.findLast((each) => each.id === id);
        return talk ? { terminal: talk.terminal, limit: talk.opening.limit } : { refused: refused("panel-talk-not-kept") as never };
      },
      talk_left_running: () => this.options.leftRunning?.() ?? { kind: "nothing" },
      task_talk_step: ({ of, step }) => {
        const talk = this.at(of.terminal);
        const [given, text] = [talk?.given.get(step), talk?.returned.get(step)];
        return given ? { given, returned: text === undefined ? null : { text, shows: { kind: "all" } } } : { refused: refused("task-talk-step-not-held") as never };
      },
      task_talk_before: () => ({ refused: refused("task-talk-before-not-held") as never }),
      task_talk: {
        open: ({ terminal }, tell) => {
          const talk = terminal === undefined ? undefined : this.at(terminal);
          if (!talk) return { refused: refused("task-talk-no-talk") as never };
          tell.snapshot({ talk: talk.view });
          talk.readers.add((change) => tell.item({ change }));
          return undefined;
        },
      },
    };
  }

  ended(terminal: string): void {
    const talk = this.at(terminal);
    if (!talk || talk.view.stands === "ended") return;
    this.calls.push({ method: "ended", params: { terminal } });
    talk.leaves();
  }
}

const EARLIER: TalkOpenInput = {
  id: "", folder: "", program: "claude-code", run: { kind: "in-the-folder" }, conversation: { kind: "new" }, panel: { kind: "of-the-folder" }, message: "",
  limit: "follows", limitOfTalk: "follows", keepsAsking: false, mayHaveHand: false, handFor: null, instructions: "", mode: "the-persons", model: null, atlasServer: { kind: "the-folder" }, connectors: [],
};

const installedOn = new WeakMap<Page, AgentTalks>();

/** The agents that stand under `page`. */
export const agentsOf = (page: Page): AgentTalks => installedOn.get(page)!;

/** Puts the agents under `page`, over the stand-in for the app installed before this. */
export async function installAgentTalks(page: Page, options: AgentTalksOptions = {}): Promise<AgentTalks> {
  const talks = new AgentTalks(options);
  installedOn.set(page, talks);
  await fakeOperations(page, talks.fakes());
  await page.exposeFunction("__endTerminal", (terminal: string) => talks.ended(terminal));
  await page.addInitScript(() => {
    type Invoke = (command: string, input?: Record<string, unknown>, options?: unknown) => Promise<unknown>;
    const shell = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; __endTerminal: (id: string) => Promise<void> };
    const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
    shell.__TAURI_INTERNALS__.invoke = async (command, input = {}, rest) =>
      command === "terminal_end" ? (await shell.__endTerminal(String(input.id)), null) : below(command, input, rest);
  });
  return talks;
}
