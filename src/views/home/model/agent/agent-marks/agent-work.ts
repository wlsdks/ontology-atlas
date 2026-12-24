import type { AcpEvent, PendingPermission } from '@/features/acp-session';
import { segmentsBelow, TURN_SILENCE_LIMIT_MS } from '@/features/acp-session';
import type { FileAnswer, FileMark } from '@/shared/lib/open-vault/evidence-protocol';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import type { UndoConversationChanges } from '@/shared/lib/agent-undo';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { groupsOfTurn } from '@/widgets/acp-chat-panel';
import { agentMarksOf, type AgentCall, type AgentChange, type AgentMarks, type AgentTurn } from '@/widgets/ontology-map';

import { turnCalls, turnIdOf, turnTools, type TurnCall } from './turn-calls';

/** What one conversation tells of its turn, as its panel holds it. */
export interface TurnReport {
  agentId: string;
  agentName: string;
  /** What a heartbeat of this agent calls it. */
  runtimeId: string;
  /** The folder the conversation is about, which is also where its agent runs. */
  folder: string;
  sessionId: string | null;
  /** The agent is at work: the panel's own `thinking`. */
  running: boolean;
  events: readonly AcpEvent[];
  pending: PendingPermission | null;
}

/** The folder's concepts as a screen shows them now. */
export interface FolderGraph {
  /** From an agent's name for a concept, or its id, to its id. */
  ids: ReadonlyMap<string, string>;
  /** The revision Rust can be asked about; null while no screen holds one. */
  at: OpenVaultIdentity | null;
  look: number;
}

/** An agent outside the app, as its heartbeat tells it. */
export interface OutsideAgent {
  name: string;
  slug: string;
  toldAtMs: number;
}

export interface AgentWorkPorts {
  conceptsOf(at: OpenVaultIdentity, look: number, paths: readonly string[], workingFolder: string): Promise<readonly FileAnswer[]>;
  /** The most files one question may name. */
  filesPerQuestion: number;
  isTracked(folder: string, path: string): Promise<boolean>;
  readChanges(folder: string, conversationId: string): Promise<UndoConversationChanges | null>;
  onUndoChanges(listener: (conversationId: string) => void): () => void;
  /** Resolves true once the undo list holds the whole turn, false for a turn with no undo behind it. */
  recordClosed(conversationId: string, events: readonly AcpEvent[]): Promise<boolean>;
  publish(folder: string, marks: AgentMarks): void;
}

/** What the undo list says of a turn, which its calls cannot: what was really written, and what still stands. */
interface Correction {
  before: Promise<UndoConversationChanges | null>;
  /** The write groups of this turn, once its record closed. */
  groups: ReadonlySet<string> | null;
  /** The files those groups still stand for, below the folder. */
  standing: readonly string[];
  /** The list holds all the turn wrote, so what it lacks was not written. */
  complete: boolean;
  /** The files the calls edited that the list keeps; it cannot correct any other. */
  tracked: ReadonlySet<string>;
  order: number;
}

interface Turn {
  report: TurnReport;
  turnId: string;
  tools: readonly unknown[];
  pending: PendingPermission | null;
  calls: readonly TurnCall[];
  phase: AgentTurn['phase'];
  /** When each call finished well, in the folder's order. */
  finished: Map<string, number>;
  silent: boolean;
  correction: Correction;
}

interface Answer {
  /** Every concept the file touches. */
  marks: readonly FileMark[];
  revision: string;
}

type Touched = Pick<AgentChange, 'concept' | 'reach'>;

interface Folder {
  graph: FolderGraph;
  turns: Map<string, Turn>;
  outside: OutsideAgent | null;
  /** When an in-app agent last finished, on the wall clock a heartbeat is dated by. */
  lastEndedMs: number;
  openedAt: Map<string, number>;
  answers: Map<string, Answer>;
  asking: boolean;
}

const NO_IDS: ReadonlyMap<string, string> = new Map();
/** The concepts of a folder let go: they come back with it, and until then its marks stand as they were last said. */
const LET_GO: FolderGraph = { ids: NO_IDS, at: null, look: 0 };
const sameItems = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((item, i) => item === b[i]);
const lastPart = (path: string): string => path.split(/[\\/]/).findLast(Boolean) ?? path;
const revisionOf = (at: OpenVaultIdentity): string => `${at.openId}:${at.revision}`;

/**
 * Follows the turns of every conversation the map's chat holds and says what each has done to the
 * folder's concepts. It belongs to the page, not to a screen: a turn goes on while the person is on
 * another screen, and coming back finds what it left.
 */
export class AgentWork {
  private readonly folders = new Map<string, Folder>();
  private readonly silences = new Map<Turn, CancelDelay>();
  /** Counts everything heard, so "after" means heard later, whatever the clock says. */
  private order = 0;

  private readonly ports: AgentWorkPorts;

  constructor(ports: AgentWorkPorts) {
    this.ports = ports;
    ports.onUndoChanges((conversationId) => {
      for (const [path, folder] of this.folders) for (const turn of folder.turns.values()) {
        if (turn.report.sessionId === conversationId && turn.correction.groups) void this.recount(path, folder, turn);
      }
    });
  }

  private folder(path: string): Folder {
    let folder = this.folders.get(path);
    if (!folder) {
      folder = { graph: { ids: NO_IDS, at: null, look: 0 }, turns: new Map(), outside: null, lastEndedMs: 0, openedAt: new Map(), answers: new Map(), asking: false };
      this.folders.set(path, folder);
    }
    return folder;
  }

  /** The concepts the folder holds now. Those of another folder, where no turn goes on, are let go. */
  setGraph(path: string, graph: FolderGraph): void {
    for (const [other, left] of this.folders) {
      if (other !== path && [...left.turns.values()].every((turn) => turn.phase === 'ended')) left.graph = LET_GO;
    }
    const folder = this.folder(path);
    folder.graph = graph;
    this.settle(path, folder);
  }

  /** No screen holds the folder's revision any more; what was heard of it stands. */
  leaveGraph(path: string): void {
    const folder = this.folder(path);
    if (folder.graph !== LET_GO) folder.graph = { ...folder.graph, at: null };
  }

  setOutside(path: string, outside: OutsideAgent | null): void {
    const folder = this.folder(path);
    folder.outside = outside;
    this.settle(path, folder);
  }

  /** The person opened a concept: its change has been seen. */
  conceptOpened(path: string, concept: string): void {
    const folder = this.folder(path);
    folder.openedAt.set(concept, (this.order += 1));
    this.settle(path, folder);
  }

  report(report: TurnReport): void {
    const folder = this.folder(report.folder);
    const held = folder.turns.get(report.agentId);
    const turnId = report.running ? turnIdOf(report.events) : null;
    if (turnId !== null && held?.turnId !== turnId) this.begin(folder, report, turnId, held);
    const turn = folder.turns.get(report.agentId);
    // A conversation opened again, or one that only waits, says nothing about a request.
    if (!turn || turn.phase !== 'running') return;
    const over = !report.running;
    // An ended conversation may already show another one's rows; only its own turn's count.
    const own = turnIdOf(report.events) === turn.turnId;
    const tools = own ? turnTools(report.events) : null;
    if (tools && (over || !sameItems(tools, turn.tools) || report.pending !== turn.pending)) {
      turn.tools = tools;
      turn.pending = over ? null : report.pending;
      turn.calls = turnCalls(tools, turn.pending, !over);
      for (const call of turn.calls) if (call.status === 'done' && !turn.finished.has(call.id)) turn.finished.set(call.id, (this.order += 1));
    } else if (over) {
      turn.pending = null;
      turn.calls = turn.calls.map((call) => (call.status === 'open' ? { ...call, status: 'failed' as const } : call));
    }
    turn.report = report;
    if (over) this.end(report.folder, folder, turn);
    else this.heard(folder, turn);
    this.settle(report.folder, folder);
  }

  /** The conversation's panel is gone, and its agent with it. */
  gone(path: string, agentId: string): void {
    const turn = this.folders.get(path)?.turns.get(agentId);
    if (turn?.phase === 'running') this.report({ ...turn.report, running: false, pending: null });
  }

  private begin(folder: Folder, report: TurnReport, turnId: string, held: Turn | undefined): void {
    if (held) this.quiet(held);
    const { sessionId } = report;
    folder.turns.delete(report.agentId);
    const told = new Set([...folder.turns.values()].flatMap((turn) => [...turn.calls.flatMap((call) => call.paths), ...turn.correction.standing]));
    for (const path of folder.answers.keys()) if (!told.has(path)) folder.answers.delete(path);
    folder.turns.set(report.agentId, {
      report, turnId, tools: [], pending: null, calls: [], phase: 'running', finished: new Map(), silent: false,
      correction: {
        before: sessionId === null ? Promise.resolve(null) : this.ports.readChanges(report.folder, sessionId),
        groups: null, standing: [], complete: false, tracked: new Set(), order: 0,
      },
    });
  }

  private quiet(turn: Turn): void {
    this.silences.get(turn)?.();
    this.silences.delete(turn);
  }

  private heard(folder: Folder, turn: Turn): void {
    this.quiet(turn);
    turn.silent = false;
    // While a request waits on the person, the quiet is theirs.
    if (turn.pending) return;
    this.silences.set(turn, pollAgain(() => {
      this.silences.delete(turn);
      turn.silent = true;
      this.settle(turn.report.folder, folder);
    }, TURN_SILENCE_LIMIT_MS));
  }

  private end(path: string, folder: Folder, turn: Turn): void {
    this.quiet(turn);
    folder.lastEndedMs = Date.now();
    const { sessionId, events } = turn.report;
    if (sessionId === null) {
      turn.phase = 'ended';
      return;
    }
    turn.phase = 'closing';
    void this.ports.recordClosed(sessionId, events).then(async (closed) => {
      if (closed) await this.correct(path, folder, turn, sessionId);
      turn.phase = 'ended';
      this.settle(path, folder);
    });
  }

  /** Reads back what the turn really wrote in the folder, by commands too. */
  private async correct(path: string, folder: Folder, turn: Turn, sessionId: string): Promise<void> {
    const [before, after] = await Promise.all([turn.correction.before, this.ports.readChanges(path, sessionId)]);
    const wrote = turn.calls.some((call) => call.writes.length > 0 || call.editsPaths);
    const groups = groupsOfTurn(before, after, wrote);
    if (groups === null || after === null) return;
    const edited = [...new Set(turn.calls.flatMap((call) => (call.editsPaths ? call.paths : [])))];
    const tracked = await Promise.all(edited.map((file) => this.isBelow(path, file) ? this.ports.isTracked(path, file) : false));
    turn.correction = {
      ...turn.correction,
      groups: new Set(groups.map((group) => group.id)),
      complete: !after.unrecorded,
      tracked: new Set(edited.filter((_, i) => tracked[i])),
      order: (this.order += 1),
    };
    this.stand(path, turn, after);
    this.ask(path, folder);
  }

  private isBelow(path: string, file: string): boolean {
    return !/^(?:[\\/~]|[A-Za-z]:)/.test(file) || segmentsBelow(path, file) !== null;
  }

  private stand(path: string, turn: Turn, changes: UndoConversationChanges): void {
    const { groups } = turn.correction;
    // An undo that stopped partway has cleared nothing until it is finished.
    const standing = changes.groups.filter((group) => groups?.has(group.id) && !(group.undone && !group.undoUnfinished));
    turn.correction.standing = [...new Set(standing.flatMap((group) => group.files.map((file) => `${path}/${file.path}`)))];
  }

  private async recount(path: string, folder: Folder, turn: Turn): Promise<void> {
    const changes = turn.report.sessionId === null ? null : await this.ports.readChanges(path, turn.report.sessionId);
    if (changes === null) return;
    this.stand(path, turn, changes);
    this.settle(path, folder);
  }

  /** Every file a turn names whose concept is not known, or was not there when a write was asked about. */
  private unasked(folder: Folder, at: OpenVaultIdentity): string[] {
    const revision = revisionOf(at);
    const paths = new Set<string>();
    const need = (path: string, again: boolean) => {
      const answer = folder.answers.get(path);
      // A file just written may be a concept the folder holds only from its next revision on.
      if (!answer || (again && answer.marks.length === 0 && answer.revision !== revision)) paths.add(path);
    };
    for (const turn of folder.turns.values()) {
      for (const call of turn.calls) for (const path of call.paths) need(path, call.editsPaths);
      for (const path of turn.correction.standing) need(path, true);
    }
    return [...paths];
  }

  private ask(path: string, folder: Folder): void {
    const { at, look } = folder.graph;
    if (at === null || folder.asking) return;
    const paths = this.unasked(folder, at).slice(0, this.ports.filesPerQuestion);
    if (paths.length === 0) return;
    folder.asking = true;
    const answered = (answers: readonly FileAnswer[] | null) => {
      folder.asking = false;
      const now = folder.graph.at;
      // The folder was opened anew, or its screen left, while the question was out: ask that one.
      if (now?.openId === at.openId) {
        paths.forEach((file, i) => {
          const answer = answers?.[i];
          folder.answers.set(file, { marks: answer?.kind === 'touches' ? answer.marks : [], revision: revisionOf(at) });
        });
      }
      this.settle(path, folder);
    };
    // A question that failed marks nothing: the chat's own row still names the file.
    this.ports.conceptsOf(at, look, paths, path).then(answered, () => answered(null));
  }

  private settle(path: string, folder: Folder): void {
    if (folder.graph === LET_GO) return;
    this.ask(path, folder);
    this.ports.publish(path, agentMarksOf(this.turnsOf(folder), folder.openedAt));
  }

  private turnsOf(folder: Folder): AgentTurn[] {
    const turns = [...folder.turns.values()].map((turn) => this.turnOf(folder, turn));
    const outside = this.outsideOf(folder);
    return outside ? [...turns, outside] : turns;
  }

  /** The heartbeat names one agent; our own writes it too, so it is another's only while it cannot be ours. */
  private outsideOf(folder: Folder): AgentTurn | null {
    const { outside } = folder;
    const concept = outside && folder.graph.ids.get(outside.slug);
    if (!outside || !concept) return null;
    if (outside.toldAtMs <= folder.lastEndedMs || [...folder.turns.values()].some((turn) => turn.phase === 'running' && turn.report.runtimeId === outside.name)) return null;
    return {
      agentId: `outside:${outside.name}`, agentName: outside.name, turnId: 'outside', phase: 'running', changes: [], waitingCallId: null, silent: false,
      calls: [{ id: `outside:${concept}`, verb: 'reading', status: 'open', places: [concept], file: null }],
    };
  }

  private turnOf(folder: Folder, turn: Turn): AgentTurn {
    return {
      agentId: turn.report.agentId,
      agentName: turn.report.agentName,
      turnId: turn.turnId,
      phase: turn.phase,
      calls: turn.calls.map((call) => this.callOf(folder, call)),
      changes: this.changesOf(folder, turn),
      waitingCallId: turn.pending?.request.toolCallId ?? null,
      silent: turn.silent,
    };
  }

  /** The concepts a file touches as the screen holds them; `undefined` until it is known. */
  private touchedBy(folder: Folder, path: string): Touched[] | undefined {
    return folder.answers.get(path)?.marks.flatMap(({ concept, reason }) => {
      const id = folder.graph.ids.get(concept);
      return id === undefined ? [] : [{ concept: id, reach: reason.kind === 'document' || reason.kind === 'path' ? 'itself' as const : 'inside' as const }];
    });
  }

  private idsOf(folder: Folder, slugs: readonly string[]): string[] {
    return slugs.flatMap((slug) => folder.graph.ids.get(slug) ?? []);
  }

  private callOf(folder: Folder, call: TurnCall): AgentCall {
    const found = call.paths.map((path) => this.touchedBy(folder, path));
    const places = found.includes(undefined) ? null : [...new Set([...this.idsOf(folder, call.slugs), ...found.flatMap((touched) => (touched ?? []).map(({ concept }) => concept))])];
    return { id: call.id, verb: call.verb, status: call.status, places, file: call.paths.length === 1 ? lastPart(call.paths[0]!) : null };
  }

  private changesOf(folder: Folder, turn: Turn): AgentChange[] {
    const { correction } = turn;
    const told: (AgentChange & { tracked: boolean })[] = [];
    for (const call of turn.calls) {
      const order = turn.finished.get(call.id);
      if (call.status !== 'done' || order === undefined) continue;
      for (const concept of this.idsOf(folder, call.writes)) told.push({ concept, reach: 'itself', order, tracked: true });
      if (call.editsPaths) for (const path of call.paths) {
        for (const touched of this.touchedBy(folder, path) ?? []) told.push({ ...touched, order, tracked: correction.tracked.has(path) });
      }
    }
    const said = told.map(({ concept, reach, order }): AgentChange => ({ concept, reach, order }));
    if (correction.groups === null) return said;
    const stood = correction.standing.map((path) => this.touchedBy(folder, path));
    // Until every file has its answer the list cannot say what it lacks.
    if (stood.includes(undefined)) return said;
    const standing = new Map<string, AgentChange['reach']>();
    for (const { concept, reach } of stood.flatMap((touched) => touched ?? [])) if (standing.get(concept) !== 'itself') standing.set(concept, reach);
    const kept = said.filter((change, i) => !told[i]!.tracked || !correction.complete || standing.has(change.concept));
    const known = new Set(kept.map((change) => change.concept));
    const missed = [...standing].filter(([concept]) => !known.has(concept));
    return [...kept, ...missed.map(([concept, reach]): AgentChange => ({ concept, reach, order: correction.order }))];
  }
}
