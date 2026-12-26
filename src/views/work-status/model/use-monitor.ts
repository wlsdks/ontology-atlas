import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from '@tanstack/react-router';

import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import { chatWaits, type ChatWait } from '@/shared/lib/agent-chat/chat-waits';
import { runningTurns } from '@/shared/lib/agent-chat/running-turns';
import { useWaitsStage } from '@/features/work-run';
import { seatAsker } from '@/features/workarounds-fix';
import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { withoutRouteFocus } from '@/shared/ui/routing/route-focus-manager';
import { readStoredJson, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { useFilePulseEnabled, useLoadReadEnabled, useSessionListReadEnabled, useSessionNamesEnabled } from '@/shared/lib/preferences/work-status-preferences';
import {
  boardAgents,
  commandsToRead,
  conversationAgentKey,
  EMPTY_RUNNING_MEMORY,
  lastLeftOf,
  rememberLoad,
  runningSeen,
  stepStartsOf,
  type RunningAgent,
  type RunningBoardInput,
  type RunningChoice,
  type RunningWait,
} from '@/shared/lib/work-status/signals/running-board';
import { forgetSessions, numbersOnly, registerSessions, registryAfterReload, reservedOf, withoutSessionNames, type SessionRegistry } from '@/shared/lib/work-status/signals/session-registry';
import { whyProcessesUnread } from '@/shared/lib/work-status/processes-refused';
import type { WorkStatusSnapshot, WorktreePulse, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import { STARTED_TASKS_ALONE, useAgentSessions } from '@/shared/lib/work-status/use-agent-sessions';
import { useStepsReadEnabled, useStepsReadSwitch } from '@/shared/lib/work-status/use-steps-read';
import { folderName } from '@/shared/lib/work-status/work-tracks';

import { answersStillOpen } from './answers-still-open';
import { isHeld } from './held-worktree';
import { addressOf, addressOnTab, searchWith } from './monitor-address';
import type { AskAnswer, MapOfRepository, Monitor, MonitorActions, MonitorAddress, MonitorGo, MonitorSession } from './monitor-view';
import { useArrivalWatch, useSelectArriving } from './use-arriving-session';
import { useCommandReads } from './use-command-reads';
import { useFilePulse } from './use-file-pulse';
import { useRunningBoard } from './use-running-board';
import { useStepTrail } from './use-step-trail';
import { useTaskSessions } from './use-task-sessions';
import { usePageVisible, useReadClock } from './use-visible-clock';
import { useWorktreeActivity } from './use-worktree-activity';
import { useWorktreeLoad, type LoadSampleEvent } from './use-worktree-load';

const NO_WAITS: readonly RunningWait[] = [];
const NO_WAIT_KEYS: readonly string[] = [];
const NO_WORKTREES: readonly WorktreeRow[] = [];

const trimSlash = (path: string) => path.replace(/[\\/]+$/, '');

/** A door shows the conversation of the open folder, or the fix seated there: never one of another folder. */
const opensHere = (wait: ChatWait, vaultRoot: string | null): boolean =>
  Boolean(wait.door) && (Boolean(wait.fixId) || (Boolean(vaultRoot && wait.folderRoot) && trimSlash(wait.folderRoot!) === trimSlash(vaultRoot!)));

const waitsOf = (waits: ReadonlyMap<string, ChatWait>, vaultRoot: string | null): readonly RunningWait[] =>
  waits.size === 0
    ? NO_WAITS
    : [...waits].map(([key, wait]) => ({
        key, agent: wait.agent, since: wait.since, folderRoot: wait.folderRoot ?? null, ask: wait.ask ?? null, answer: wait.answer ?? null,
        opensHere: opensHere(wait, vaultRoot), agentPid: wait.agentPid ?? null,
      }));

/** Whether the open map is of this repository: the open folder, or the code folder connected to it, lies in one of its worktrees. */
export function mapOfRepository(vaultRoot: string | null, codeFolder: string | null, worktreePaths: readonly string[]): MapOfRepository {
  if (!vaultRoot) return 'none';
  const folders = [vaultRoot, ...(codeFolder ? [codeFolder] : [])].map(trimSlash);
  return worktreePaths.some(path => {
    const root = trimSlash(path);
    return folders.some(folder => folder === root || folder.startsWith(`${root}/`));
  })
    ? 'same'
    : 'other';
}

/** Whether the open folder lies in the main checkout and in no other worktree: the deepest one that holds it. */
export function isInMainCheckout(vaultRoot: string | null, worktrees: readonly Pick<WorktreeRow, 'path' | 'mainCheckout'>[]): boolean {
  if (!vaultRoot) return false;
  const holding = worktrees.filter(worktree => `${trimSlash(vaultRoot)}/`.startsWith(`${trimSlash(worktree.path)}/`));
  return holding.sort((a, b) => b.path.length - a.path.length)[0]?.mainCheckout ?? false;
}

/** The system, told by what it can read: Windows lists no program, Linux has no load source. Never by a switch the person set, or by a list that was not read this once. Before the first read the computer itself tells it. */
export function platformOf(snapshot: Pick<WorkStatusSnapshot, 'agentProcessesRead' | 'loadRead'> | null, userAgent: string): Monitor['platform'] {
  if (snapshot === null) return hostPlatformFrom(userAgent);
  if (snapshot.agentProcessesRead.kind === 'unknown' && snapshot.agentProcessesRead.why === 'no-source') return 'windows';
  return snapshot.loadRead.kind === 'unknown' ? 'linux' : 'macos';
}

const waitingSinceMs = (session: MonitorSession) => session.agent.ask?.sinceMs ?? Number.POSITIVE_INFINITY;

/** The sessions that need the person now, the one that has waited longest first. */
export function waitingSessions(sessions: readonly MonitorSession[]): MonitorSession[] {
  return sessions
    .filter(session => session.endedAtMs === null && session.agent.group === 'needsYou')
    .sort((a, b) => (waitingSinceMs(a) === waitingSinceMs(b) ? a.number - b.number : waitingSinceMs(a) - waitingSinceMs(b)));
}

/** Whether a request may take focus now: nothing else holds it, so the person was not about to type or press elsewhere. */
const focusIsFree = () => {
  const active = document.activeElement;
  return active === null || active === document.body || active.id === 'main';
};

const NUMBERS_KEY = 'ontology-atlas:work-status:session-numbers';
/** Kept beside the page, so numbers and colours survive leaving it; one repository's at a time. `root` is `null` right after a load: which one the page showed is not stored. */
let keptSessions: { root: string | null; registry: SessionRegistry } = { root: null, registry: registryAfterReload(readStoredJson(NUMBERS_KEY, 'session'), Date.now()) };
let keptNumbers = '';

function keepSessions(root: string, registry: SessionRegistry) {
  keptSessions = { root, registry: numbersOnly(registry) };
  const numbers = JSON.stringify(reservedOf(registry));
  if (numbers !== keptNumbers) writeStoredText(NUMBERS_KEY, numbers, 'session');
  keptNumbers = numbers;
}

/**
 * Every session of the repository at `root` with the number and colour it keeps; nothing is numbered before a read.
 * A list the system `refused` ends no session, since it does not tell which still run: each keeps its number, and only
 * those that `agents` names are given.
 */
function useSessionRegistry(root: string, agents: readonly RunningAgent[], worktrees: readonly WorktreeRow[], { read, refused }: { read: boolean; refused: boolean }, nowMs: number, namesOn: boolean): readonly MonitorSession[] {
  const [registry, setRegistry] = useState(() => (keptSessions.root === root || keptSessions.root === null ? keptSessions.registry : forgetSessions(keptSessions.registry)));
  const held = namesOn ? registry : withoutSessionNames(registry);
  const unseen = refused ? held.sessions.filter(session => session.endedAtMs === null && !agents.some(agent => agent.key === session.agent.key)).map(session => session.agent) : [];
  const current = read ? registerSessions(held, [...agents, ...unseen], nowMs, lastLeftOf(worktrees)) : held;
  if (current !== registry) setRegistry(current);
  useEffect(() => {
    keepSessions(root, current);
  }, [root, current]);
  return useMemo(() => (refused ? current.sessions.filter(session => agents.includes(session.agent)) : current.sessions), [refused, current, agents]);
}

/** Pushes on a tab change, replaces for everything within a tab. */
function useMonitorGo(address: MonitorAddress, setFocusPort: (pressed: Monitor['focusPort']) => void): MonitorGo {
  const navigate = useNavigate({ from: '/$locale/work-status' });
  const replaceSearch = useReplaceSearch<MonitorSearch>();
  return useMemo(() => {
    const replace = (next: MonitorAddress) => replaceSearch(previous => searchWith(previous, next));
    return {
      openTab(tab, to) {
        setFocusPort(to?.port === undefined ? null : { port: to.port });
        void navigate({ to: '/$locale/work-status/', search: previous => withoutRouteFocus(searchWith(previous, addressOnTab(address, tab, to))), resetScroll: false });
      },
      select: session => replace({ ...address, session }),
      setTimeline: patch => replace({ ...address, ...patch }),
    };
  }, [address, navigate, replaceSearch, setFocusPort]);
}

/** An unknown session leaves the address once the sessions are read, and Windows arrives on its one full tab. */
function useAddressCorrections(address: MonitorAddress, search: MonitorSearch, monitor: Pick<Monitor, 'reading' | 'sessions' | 'platform'>, go: MonitorGo) {
  const { reading, sessions, platform } = monitor;
  const unknown = !reading && address.session !== null && !sessions.some(session => session.key === address.session);
  useEffect(() => {
    if (unknown) go.select(null);
  }, [unknown, go]);
  const replaceSearch = useReplaceSearch<MonitorSearch>();
  const arrived = useRef(false);
  const named = search.view !== undefined;
  useEffect(() => {
    if (reading || arrived.current) return;
    arrived.current = true;
    if (platform === 'windows' && !named) replaceSearch(previous => ({ ...previous, view: 'worktrees' }));
  }, [reading, platform, named, replaceSearch]);
}

export interface MonitorRead {
  /** The repository as asked for; the page is another one for another repository. */
  root: string;
  /** `null` until the first read. */
  snapshot: WorkStatusSnapshot | null;
  /** The open folder, whose map may be of this repository. */
  vaultRoot: string | null;
  /** The code folder connected to its project, which may be this repository too. */
  codeFolder: string | null;
  search: MonitorSearch;
  /** When the snapshot was read, while later reads of it are late or come without the processes. */
  heldSinceMs?: number | null;
  /** `root` can be read; otherwise only the tasks Atlas started are, and nothing is said of any repository. */
  isUsable?: boolean;
}

/** Every read, held answer and move of Monitor for one repository: what its four tabs draw from. */
export function useMonitor({ root, snapshot, vaultRoot, codeFolder, search, heldSinceMs = null, isUsable = true }: MonitorRead): Monitor {
  const navigate = useNavigate({ from: '/$locale' });
  const address = useMemo(() => addressOf(search), [search]);
  const visible = usePageVisible();
  const nowMs = useReadClock();
  const readyRoot = snapshot?.root ?? null;
  const worktrees = snapshot?.worktrees ?? NO_WORKTREES;
  const worktreeIds = useMemo(() => worktrees.map(worktree => worktree.id), [worktrees]);

  const list = useSessionListReadEnabled();
  const names = useSessionNamesEnabled();
  const pulseOn = useFilePulseEnabled();
  const loadOn = useLoadReadEnabled();
  const steps = useStepsReadEnabled();
  useStepsReadSwitch(steps);
  const arrival = useArrivalWatch();
  const sessionList = useAgentSessions(isUsable ? readyRoot : STARTED_TASKS_ALONE, list, names, arrival.watch, steps);
  const pulse = useFilePulse(readyRoot, worktreeIds, pulseOn);
  const pulseRecord = useMemo<Readonly<Record<string, WorktreePulse>> | null>(
    () => (pulse.status === 'read' ? Object.fromEntries(pulse.worktrees) : null),
    [pulse.status, pulse.worktrees],
  );
  const heldWorktrees = useMemo(
    () => new Set(worktrees.filter(isHeld).map(worktree => worktree.id)),
    [worktrees],
  );
  const activity = useWorktreeActivity(readyRoot, snapshot?.baseBranch ?? null, worktreeIds, heldWorktrees, pulse.worktrees);
  const trail = useStepTrail(readyRoot, steps && list);

  const chatWaitMap = useSyncExternalStore(chatWaits.subscribe, chatWaits.read, chatWaits.readServer);
  const chatAsks = useMemo(() => waitsOf(chatWaitMap, vaultRoot), [chatWaitMap, vaultRoot]);
  const turns = useSyncExternalStore(runningTurns.subscribe, runningTurns.read, runningTurns.read);
  const stops = useMemo(() => new Map(turns.map(turn => [conversationAgentKey(turn.conversation), turn.stop])), [turns]);
  // NUL never occurs in a command, so a heredoc's own lines survive the round trip.
  const commandsKey = commandsToRead(chatAsks, [...sessionList.rows, ...sessionList.inTasks]).join('\0');
  const commands = useMemo(() => (commandsKey ? commandsKey.split('\0') : []), [commandsKey]);
  const commandReads = useCommandReads(commands, visible);
  const seen = useSyncExternalStore(runningSeen.subscribe, runningSeen.read, runningSeen.read);
  // While no session is read, a board is judged at the time of its read: minutes that nobody read make no agent quiet.
  const boardAtMs = sessionList.status === 'refused' && heldSinceMs !== null ? heldSinceMs : nowMs;
  const input = useMemo<RunningBoardInput>(
    () => ({ nowMs: boardAtMs, worktrees, sessions: sessionList.rows, activity, pulse: pulseRecord, waits: chatAsks, turns, commandReads, seen }),
    [boardAtMs, worktrees, sessionList.rows, activity, pulseRecord, chatAsks, turns, commandReads, seen],
  );
  const inTasks = useTaskSessions(sessionList.inTasks, input, list && names);
  const [loadMemory, setLoadMemory] = useState(EMPTY_RUNNING_MEMORY);
  const [held, setHeld] = useState(false);
  // The list is what a hand holds: on another tab nothing is held, however the person left it.
  if (held && address.tab !== 'sessions') setHeld(false);
  const { board, fresh } = useRunningBoard(input, loadMemory.hands, held && visible, list && names);
  const agents = useMemo(() => boardAgents(fresh), [fresh]);
  const processesUnread = whyProcessesUnread(snapshot);
  const sessions = useSessionRegistry(root, agents, worktrees, { read: snapshot !== null, refused: processesUnread !== null }, nowMs, list && names);
  const waits = useMemo(() => waitingSessions(sessions), [sessions]);

  // A request drawn in the list is answered there: the work card asking the same steps aside.
  const shownWaitKeys = useMemo(() => boardAgents(board).flatMap(agent => (agent.ask?.kind === 'atlas' ? [agent.ask.waitKey] : [])), [board]);
  useWaitsStage(visible && address.tab === 'sessions' ? shownWaitKeys : NO_WAIT_KEYS);

  const pids = useMemo(() => [...new Set(agents.flatMap(agent => (agent.pid === null ? [] : [agent.pid])))].sort((a, b) => a - b), [agents]);
  const pidsKey = pids.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the same pids in a new array ask nothing new
  const stablePids = useMemo(() => pids, [pidsKey]);
  const stepStarts = useMemo(() => stepStartsOf(sessionList.rows), [sessionList.rows]);
  const onSample = useCallback((sample: LoadSampleEvent) => setLoadMemory(memory => rememberLoad(memory, sample)), []);
  const load = useWorktreeLoad(readyRoot, loadOn, stablePids, stepStarts, onSample);

  const [answers, setAnswers] = useState<ReadonlyMap<string, AskAnswer>>(() => new Map());
  // A press is kept while its request is open or its row still shows what came of it; then it leaves.
  const openAnswers = answersStillOpen(answers, chatWaitMap, shownWaitKeys);
  if (openAnswers !== answers) setAnswers(openAnswers);
  const claimed = useRef(new Set<string>());
  const claimFocus = useCallback((waitKey: string) => {
    if (claimed.current.has(waitKey)) return false;
    claimed.current.add(waitKey);
    return focusIsFree();
  }, []);
  const actions = useMemo<MonitorActions>(() => ({
    answers,
    stops,
    claimFocus,
    onAnswer: (waitKey: string, choice: RunningChoice) => {
      const answer = { choice, response: chatWaits.respond(waitKey, choice) };
      setAnswers(current => new Map(current).set(waitKey, answer));
      return answer;
    },
    onOpenThere: (waitKey: string) => {
      const wait = chatWaits.read().get(waitKey);
      if (wait?.door && opensHere(wait, vaultRoot) && seatAsker(wait.door, wait.fixId ?? null)) void navigate(wait.door);
    },
    onSeen: runningSeen.mark,
    hold: setHeld,
  }), [answers, stops, claimFocus, navigate, vaultRoot]);

  const map = useMemo(() => mapOfRepository(vaultRoot, codeFolder, worktrees.map(worktree => worktree.path)), [vaultRoot, codeFolder, worktrees]);
  const gitOpensHere = useMemo(() => isInMainCheckout(vaultRoot, worktrees), [vaultRoot, worktrees]);
  const platform = platformOf(snapshot, navigator.userAgent);
  const reading = (isUsable && snapshot === null) || (sessionList.status === 'pending' && processesUnread === null);
  const [focusPort, setFocusPort] = useState<Monitor['focusPort']>(null);
  const go = useMonitorGo(address, setFocusPort);
  useAddressCorrections(address, search, { reading: reading || processesUnread !== null, sessions, platform }, go);
  useSelectArriving(arrival.notFound, sessions, address, go.select);

  return {
    nowMs,
    visible,
    reading,
    root: readyRoot ?? root,
    repository: snapshot?.repository ?? folderName(root),
    baseBranch: snapshot?.baseBranch ?? null,
    map,
    gitOpensHere,
    platform,
    processesUnread,
    switches: { list, names, steps, pulse: pulseOn, load: loadOn },
    sessionList: sessionList.status,
    sessionsReadAtMs: sessionList.readAtMs,
    board,
    waits,
    sessions,
    inTasks,
    address,
    selected: sessions.find(session => session.key === address.session) ?? null,
    focusPort: address.tab === 'resources' ? focusPort : null,
    worktrees,
    activity,
    pulse: pulseRecord,
    load,
    trail,
    go,
    actions,
  };
}
