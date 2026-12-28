import type { StaysFor } from '@/features/agent-talk';
import { createChatDraftStore } from '@/shared/lib/agent-chat/chat-drafts';
import type { DraftStore } from '@/shared/lib/agent-chat/use-message-box';
import { folderHolder, folderHolds, type FolderHold } from '@/shared/lib/agent-chat/folder-holds';

import type { AgentTalkPanelProps, HeldRequest, OpeningRequest } from '../ui/chat-panel/chat-panel-props';
import { agentNameOf, chatScreenOf, type FolderBusy } from './folder-busy';
import { openingLedger } from './opening-ledger';
import { dockOf, sameDock, strayWords, type UnsentWords } from './stray-words';

/** Why a turn ended before its answer: the switch to another tool, or its own closing. */
type CutOffReason = 'cutOff' | 'closed';

/** Whether anything else of the conversation goes on, which the words given back must not deny; or why a sent one ended. */
export type NotSentReason = 'alone' | 'beside' | 'replaced' | CutOffReason;

/** A request its conversation has yet to send: a `door` the person pressed, or one `typed` for a starting agent. */
export type WaitingRequest = {
  text: string;
  /** What a message calls it. */
  named: string;
  /** Ends the wait: nothing sends the request or names it again, and typed words wait for their dock's composer. */
  settle: () => void;
} & ({ kind: 'door'; nonce: number } | { kind: 'typed' });

/** `takeBack` empties the panel's own copy, so a request given back in words is never sent there. */
interface TypedRequest {
  held: HeldRequest;
  takeBack: () => void;
}

/** What the host of a request hears once the screen it was pressed on has gone; one of these ends it. */
export interface LeftRequest {
  /** The person takes it back: the host ends its run and calls `release`. */
  withdraw: () => void;
  started: () => void;
  /** A screen shows the conversation again, so the request is that screen's. */
  taken: () => void;
  /** The agent did not start, or its panel went, and nothing tries again. */
  unsent: () => void;
}

export interface KeptPanel {
  key: string;
  props: AgentTalkPanelProps;
  node: HTMLDivElement;
  /** Its dock's unsent words, which outlive this panel. A screen may hand its own. */
  drafts: DraftStore;
  seated: boolean;
  /**
   * Its seat stays drawn behind another screen (`standBehind`): it counts as away in all but this, that
   * nothing drops the panel, and at rest its agent waits the ten minutes unless its folder is wanted.
   */
  stands: boolean;
  busy: boolean;
  /** Its agent program runs, so what it started may too; its session ends it (`leftAtRest`). */
  agentUp: boolean;
  /** Its agent of before may still run: it holds the folder as one that is up, until its session knows. */
  isRejoining: boolean;
  /** Why that agent stays though its screen was left at rest; null while the session still looks. */
  staysFor: StaysFor | null;
  /** On show at rest it was looked at, and neither a command nor a message of it goes on. */
  leftNothing: boolean;
  readOnly: boolean;
  outlives: boolean;
  stop: (() => void) | null;
  /** The turn stands on a permission card: paused until the person answers it on its screen. */
  waiting: boolean;
  /** The turn has stood on such a card, so it holds the folder until it ends, answered or not. */
  waited: boolean;
  /** What the running turn answers, a door's `request` or typed words; null once the person stops it. */
  answering: { named: string; request: OpeningRequest | null } | null;
  /** The request its screen passes, sent or not. */
  asks: number | null;
  /** The tool the person last picked in this conversation. */
  picked: string | null;
  /** Kept with no screen: its turn was left running, or ended while its screen was being left. */
  held: boolean;
  /** Whether the screen that seats it is still the one a person is on. */
  isScreenOnShow: () => boolean;
  /**
   * Takes back a request held for an agent that is still connecting; null once its turn runs. Until
   * then the panel is not busy, yet it holds the folder and stays with no screen.
   */
  withdraw: (() => void) | null;
  /** The host of a request whose screen has gone; without `withdraw`, one behind a turn still running. */
  left: LeftRequest | null;
  /** Typed requests the panel takes into its composer once that is on screen. */
  handed: readonly UnsentWords[];
  /**
   * The person sent words here that wait for the folder and went to look at another agent of the dock. The words
   * are this conversation's: it stays out of sight, and sends them once the folder is free.
   */
  queued: boolean;
  /** A door's request followed here behind a turn, for a screen that came back without it. */
  carried: OpeningRequest | null;
  /** Set from a throw until the panel reports again, with the request it had then. */
  broke: { nonce: number | null } | null;
  /** How many times a new request has rebuilt a panel that threw. */
  round: number;
}

export type BusyReporter = (
  busy: boolean, readOnly?: boolean, outlives?: boolean, stop?: (() => void) | null, waiting?: boolean, stopping?: boolean,
) => void;

const NONE: readonly KeptPanel[] = [];
const SCREEN_BOUND = [
  'onMapIntent',
  'onPresentationOpenMap',
  'onPresentationVisibilityChange',
  'onHoverSlug',
  'onOntologyRelationPreviewChange',
  'onRuntimeChange',
  'onSuggestionAction',
  'onDraftPresenceChange',
  'noticeActions',
  'beforeComposer',
  'emptyNote',
  'headSlot',
] as const satisfies ReadonlyArray<keyof AgentTalkPanelProps>;

let panels: readonly KeptPanel[] = NONE;
let parking: HTMLElement | null = null;
const listeners = new Set<() => void>();
const busyReporters = new Map<string, BusyReporter>();
const agentReporters = new Map<string, (up: boolean, staysFor?: StaysFor | null, isRejoining?: boolean, leftNothing?: boolean) => void>();
const sentReporters = new Map<string, (nonce: number) => void>();
const typedReporters = new Map<string, (held: HeldRequest | null, takeBack?: () => void) => void>();
const typedSettledReporters = new Map<string, () => void>();
const handedDroppers = new Map<string, (inBox: readonly HeldRequest[]) => void>();
const stopReporters = new Map<string, (nonce: number, over?: boolean) => void>();
const stuckReporters = new Map<string, (nonce: number | null) => void>();
const unsentReporters = new Map<string, (nonce: number) => void>();
const toolPickers = new Map<string, (runtimeId: string) => void>();
const turnReporters = new Map<string, NonNullable<AgentTalkPanelProps['onTurnStarted']>>();
/** What the person typed in each panel for an agent that is still starting. */
const typedRequests = new Map<string, TypedRequest>();
/** Says on whatever screen is open that a request was not sent. */
let sayNotSent: ((named: string, reason: NotSentReason) => void) | null = null;

function withStrayWords(panel: KeptPanel): KeptPanel {
  const stray = panel.seated ? strayWords.take(panel.key) : [];
  return stray.length > 0 ? { ...panel, handed: [...panel.handed, ...stray] } : panel;
}

/** Whether the person can see the panel's composer and what it says. */
export function onScreen(panel: KeptPanel): boolean {
  return panel.seated && panel.props.putAway !== true;
}

/** Whether the conversation has work of its own, so the agent did start or something is still to be sent. */
const atWork = (panel: KeptPanel | undefined) => panel !== undefined && (panel.busy || panel.withdraw !== null);

/** The door's request the panel carries for its screen, while nothing has sent it or taken it back. */
const waitingCarried = ({ carried }: KeptPanel) => (carried && !openingLedger.isSpent(carried.nonce) ? carried : null);

function announce() {
  listeners.forEach((listener) => listener());
}

function publish(next: readonly KeptPanel[]) {
  const gone = panels.filter((panel) => !next.some((other) => other.key === panel.key));
  for (const panel of gone) {
    const typed = panel.left ? undefined : typedRequests.get(panel.key);
    strayWords.add(panel.key, panel.props.runtimeId, typed ? [...panel.handed, { held: typed.held, told: false }] : panel.handed);
  }
  panels = next.map(withStrayWords);
  for (const map of [busyReporters, agentReporters, sentReporters, typedReporters, typedSettledReporters, handedDroppers, stopReporters, stuckReporters, unsentReporters, toolPickers, turnReporters, typedRequests]) {
    for (const key of map.keys()) if (!next.some((panel) => panel.key === key)) map.delete(key);
  }
  folderHolds.tell('kept-panels', panels.flatMap(holdOf));
  announce();
  const beside = gone.some(atWork);
  for (const { text } of strayWords.tell()) sayNotSent?.(text, beside ? 'beside' : 'alone');
  for (const panel of gone) {
    const carried = panel.left ? null : waitingCarried(panel);
    const known = carried !== null && openingLedger.showsUnsent(panel.key, carried.nonce);
    const stopped = openingLedger.forget(panel.key);
    if (stopped !== null) panel.props.onOpeningRequestUnsent?.(stopped);
    if (carried) {
      const named = openingLedger.nameOf(carried);
      if (takeBack(carried.nonce) && !known) sayNotSent?.(named, atWork(panel) ? 'beside' : 'alone');
    }
    panel.left?.unsent();
  }
}

function patch(key: string, change: Partial<KeptPanel>) {
  if (!panels.some((panel) => panel.key === key)) return;
  publish(panels.map((panel) => (panel.key === key ? { ...panel, ...change } : panel)));
}

/** Takes a door's request from every panel but the one that sends it, or from all; never from one it went on in. */
function dropCopies(nonce: number, owner?: string) {
  const carries = (panel: KeptPanel) => panel.key !== owner && panel.props.openingRequest?.nonce === nonce
    && (owner === undefined || (panel.left === null && panel.withdraw === null));
  if (!panels.some(carries)) return;
  publish(panels.map((panel) => (carries(panel) ? { ...panel, carried: null, props: { ...panel.props, openingRequest: null } } : panel)));
}

/** Nothing sends the request after this; false when it was sent or taken back before. */
function takeBack(nonce: number): boolean {
  if (!openingLedger.spend(nonce)) return false;
  dropCopies(nonce);
  return true;
}

/** Puts words nothing sends in the panel's composer, with a message while that is out of sight. */
function handWords(panel: KeptPanel, held: HeldRequest) {
  const told = !onScreen(panel);
  if (told) {
    const door = panel.props.openingRequest;
    const doorWaits = door && !openingLedger.isSpent(door.nonce) && !openingLedger.showsUnsent(panel.key, door.nonce);
    sayNotSent?.(held.text, atWork(panel) || doorWaits ? 'beside' : 'alone');
  }
  patch(panel.key, { handed: [...panel.handed, { held, told }] });
}

/** Whether a turn may keep running once its screen is gone, and so also be answered from another one. */
export function turnRunsAway(
  parksTurns: AgentTalkPanelProps['parksTurns'],
  turn: Pick<KeptPanel, 'readOnly' | 'outlives'>,
): boolean {
  return parksTurns !== 'chosen' || turn.readOnly || turn.outlives;
}

function mayRunAway(panel: KeptPanel): boolean {
  return panel.busy && turnRunsAway(panel.props.parksTurns, panel);
}

function holdsFolder(panel: KeptPanel): boolean {
  return panel.withdraw !== null || (panel.busy && (panel.outlives || panel.waited) && !panel.readOnly);
}

function holdOf(panel: KeptPanel): FolderHold[] {
  const { key, props, waiting, stop, busy, readOnly } = panel;
  const holds = holdsFolder(panel);
  if (!props.vaultRoot || (!holds && (!busy || readOnly))) return [];
  return [{ key, folder: props.vaultRoot, waiting, stop, yields: !holds }];
}

/**
 * Whether another conversation would end something by taking the folder from this one, which no
 * screen shows: an answer it still writes, or its agent at rest, whose commands end with it. Picking
 * another agent in one dock is no wish to stop the first: the second waits for the folder.
 */
function goesOnAway(panel: KeptPanel): boolean {
  if (panel.seated || panel.readOnly) return false;
  if (panel.queued) return false;
  if (panel.stands && requestWaits(panel)) return true;
  return panel.busy ? keptAway(panel) : panel.agentUp || panel.isRejoining;
}

/**
 * Whether a panel stays once its screen is gone. A turn waiting on its card runs nothing until the
 * person answers it, so it waits whatever `parksTurns` says. One at rest stays until its session has
 * ended its agent, which it does at once unless a command the agent started still runs.
 */
function keptAway(panel: KeptPanel): boolean {
  return panel.queued || panel.held || panel.withdraw !== null || mayRunAway(panel) || (panel.busy ? panel.waiting : panel.agentUp || panel.isRejoining);
}

/** Whether the panel still has something to send, which its agent goes on starting for. */
const requestWaits = (panel: KeptPanel) => keptPanels.waitingRequests(panel.key, panel.props.openingRequest ?? null).length > 0;

/** Folders an answer may be sent in from a screen without a panel, by who asks. */
const wantedFolders = new Map<symbol, { key: string; folder: string }>();

/** Whether another conversation of its folder is open, at work or about to be, for which this one's agent gives way. */
function isFolderWanted(panel: KeptPanel): boolean {
  const { key, props: { vaultRoot } } = panel;
  if (!vaultRoot) return false;
  return panels.some((other) => other.key !== key && other.props.vaultRoot === vaultRoot
    && (other.busy || other.withdraw !== null || (other.seated && other.props.sessionEnabled !== false)))
    || folderHolds.read().some((hold) => hold.key !== key && hold.folder === vaultRoot)
    || wantsFolderOf(panel);
}

/** Drops a panel no screen shows once nothing keeps it. */
function dropUnkept(key: string) {
  const panel = panels.find((candidate) => candidate.key === key);
  if (!panel || panel.seated || panel.stands || keptAway(panel)) return;
  panel.node.remove();
  publish(panels.filter((candidate) => candidate !== panel));
}

function prune() {
  const kept = panels.filter((panel) => panel.seated || panel.stands || keptAway(panel));
  if (kept.length === panels.length) return;
  const gone = panels.filter((panel) => !kept.includes(panel));
  for (const panel of gone) panel.node.remove();
  publish(kept);
  for (const { busy, answering } of gone) if (busy && answering) sayNotSent?.(answering.named, 'closed');
}

function readsOnly(panel: KeptPanel): boolean {
  return panel.busy && panel.readOnly;
}

/** Whether the panel ends as the conversation `key` starts its session. */
function isRival(panel: KeptPanel, key: string, props: AgentTalkPanelProps): boolean {
  return props.sessionEnabled !== false && panel.key !== key && !panel.seated && !panel.stands && !panel.queued && !readsOnly(panel) && !holdsFolder(panel) && !goesOnAway(panel)
    && (panel.props.vaultRoot === props.vaultRoot || !panel.busy);
}

/** An answer that finished out of sight waits for the person no longer, once they open another conversation. */
function letGo(panel: KeptPanel, key: string): KeptPanel {
  const lets = panel.key !== key && !panel.seated && panel.held && !panel.busy && panel.withdraw === null;
  return lets ? { ...panel, held: false } : panel;
}

/** `opened`: the person opened the conversation, though it may have to wait for the folder. */
function withoutRivals(key: string, props: AgentTalkPanelProps, opened = props.sessionEnabled !== false): readonly KeptPanel[] {
  const gone = panels.filter((panel) => isRival(panel, key, props));
  for (const panel of gone) panel.node.remove();
  const rest = panels.filter((panel) => !gone.includes(panel));
  return opened ? rest.map((panel) => letGo(panel, key)) : rest;
}

const asksOf = (props: AgentTalkPanelProps) => props.openingRequest?.nonce ?? null;

/**
 * The switch to another tool ended the turn of `cut`: the tool the person picked there sends its
 * request again if its screen still passes it. Any other tool was not asked, so the request is said
 * not to have finished.
 */
function handOver({ answering, picked }: KeptPanel, runtimeId: string | null, asks: number | null) {
  if (answering === null) return;
  const { named, request } = answering;
  if (request && !request.saysEnded && picked === runtimeId && asks === request.nonce) openingLedger.reopen(request.nonce, named);
  else if (!request?.saysEnded) sayNotSent?.(named, 'cutOff');
}

/** The turns that end as this conversation starts are handed over within its dock, and said to have closed elsewhere. */
function settleEndedTurns(key: string, props: AgentTalkPanelProps) {
  const ended = panels.filter((panel) => panel.key !== key && !panel.seated && panel.busy && panel.answering !== null
    && (isRival(panel, key, props) || (!keptAway(panel) && sameDock(panel.key, panel.props.runtimeId, key))));
  if (ended.length === 0) return;
  publish(panels.map((panel) => (ended.includes(panel) ? { ...panel, answering: null } : panel)));
  for (const panel of ended) {
    if (sameDock(panel.key, panel.props.runtimeId, key)) handOver(panel, props.runtimeId, asksOf(props));
    else if (panel.answering) sayNotSent?.(panel.answering.named, 'closed');
  }
}

/** A screen's new request rebuilds a panel that threw: nothing else would send it. A held one keeps the failure. */
function rebuiltFor(panel: KeptPanel, props: AgentTalkPanelProps): Partial<KeptPanel> {
  const nonce = props.openingRequest?.nonce;
  if (!panel.broke || panel.withdraw !== null || nonce === undefined || nonce === panel.broke.nonce) return {};
  return { broke: null, round: panel.round + 1 };
}

/** A request held for a connecting agent goes on under a dock whose own session is not on yet. */
function propsFor(panel: KeptPanel, screenProps: AgentTalkPanelProps): AgentTalkPanelProps {
  const carried = waitingCarried(panel);
  const props = carried && !screenProps.openingRequest ? { ...screenProps, openingRequest: carried } : screenProps;
  return panel.withdraw === null ? props : { ...props, sessionEnabled: true };
}

/** A request the person presses takes the place of one the panel carried for a screen that came back. */
function replaceCarried(key: string, props: AgentTalkPanelProps) {
  const carried = panels.find((panel) => panel.key === key)?.carried;
  if (!carried || !props.openingRequest || props.openingRequest.nonce === carried.nonce) return;
  const named = openingLedger.nameOf(carried);
  if (takeBack(carried.nonce) && carried.text !== props.openingRequest.text) sayNotSent?.(named, 'replaced');
}

/** A request carried in this dock goes with the person to the tool they pick, unless they stopped it or that one has its own. */
function carriedOver(key: string, props: AgentTalkPanelProps): OpeningRequest | null {
  const from = panels.find((panel) => panel.key !== key && !panel.seated && panel.left === null && panel.withdraw === null
    && waitingCarried(panel) !== null && sameDock(panel.key, panel.props.runtimeId, key));
  const carried = from ? waitingCarried(from) : null;
  if (carried === null) return null;
  const there = panels.find((panel) => panel.key === key);
  const taken = props.openingRequest ?? (there?.left || (there && waitingCarried(there)) ? there.props.openingRequest : null);
  if (!taken && !openingLedger.stoppedElsewhere(key, carried.nonce)) {
    dropCopies(carried.nonce, key);
    return carried;
  }
  const named = openingLedger.nameOf(carried);
  if (takeBack(carried.nonce) && taken && taken.text !== carried.text) sayNotSent?.(named, props.openingRequest ? 'replaced' : 'beside');
  return null;
}

/** One panel owns a door's request: the one its screen shows now, unless the person stopped it in another. */
function ownRequest(key: string, props: AgentTalkPanelProps) {
  const nonce = props.openingRequest?.nonce;
  if (nonce === undefined) return;
  if (!openingLedger.stoppedElsewhere(key, nonce)) dropCopies(nonce, key);
  else if (takeBack(nonce)) props.onOpeningRequestUnsent?.(nonce);
}

function withoutSpent(props: AgentTalkPanelProps): AgentTalkPanelProps {
  return props.openingRequest && openingLedger.isSpent(props.openingRequest.nonce) ? { ...props, openingRequest: null } : props;
}

/** The props of the screen that went, telling the request's host what becomes of it. */
function leftProps(props: AgentTalkPanelProps, left: LeftRequest): AgentTalkPanelProps {
  return {
    ...props,
    sessionEnabled: true,
    onTurnStarted: (start) => {
      left.started();
      return props.onTurnStarted?.(start) ?? null;
    },
    onOpeningRequestUnsent: (nonce, panelGone) => {
      props.onOpeningRequestUnsent?.(nonce, panelGone);
      left.unsent();
    },
  };
}

function newPanel(key: string, props: AgentTalkPanelProps, seated: boolean): KeptPanel {
  const node = document.createElement('div');
  node.className = 'contents';
  node.dataset.keptAgentPanel = key;
  return {
    key, props, node, drafts: createChatDraftStore(dockOf(key, props.runtimeId)), seated, stands: false, busy: false, agentUp: false, isRejoining: false, staysFor: null, leftNothing: false, readOnly: false, outlives: false, stop: null, waiting: false, waited: false, answering: null, asks: asksOf(props), picked: null, held: false, isScreenOnShow: () => true, withdraw: null, left: null, handed: [], queued: false, carried: null,
    broke: null, round: 0,
  };
}

/** Whether words the person left in another conversation wait for the folder of this one. */
const wordsWaitFor = ({ key, props: { vaultRoot } }: KeptPanel): boolean =>
  panels.some((other) => other.key !== key && other.queued && other.props.vaultRoot === vaultRoot);

/**
 * Whether its agent ends without the ten minutes: its screen was left at rest, or, where it stands, its folder is
 * wanted. An answer nobody read yet keeps it, unless words wait for the folder: the answer itself stays.
 */
export function leftAtRest(panel: KeptPanel): boolean {
  if (panel.seated || panel.queued || panel.busy || panel.withdraw !== null) return false;
  const areAwaited = wordsWaitFor(panel);
  if (panel.held && !areAwaited) return false;
  return !panel.stands || (areAwaited && !requestWaits(panel)) || (!requestWaits(panel) && isFolderWanted(panel));
}

const wantsFolderOf = ({ key, props: { vaultRoot } }: KeptPanel) => [...wantedFolders.values()].some((wanted) => wanted.key !== key && wanted.folder === vaultRoot);

/** Whether words wait to be sent in its folder through another conversation. */
export const isAwaitedOnShow = (panel: KeptPanel): boolean => panel.seated && !panel.busy
  && (wantsFolderOf(panel) || wordsWaitFor(panel));

/** Another conversation on show that is at rest in the folder and left a command running there, or perhaps one. */
export function restsWithCommand(key: string, vaultRoot: string | null): KeptPanel | null {
  if (!vaultRoot) return null;
  return panels.find((panel) => panel.key !== key && panel.seated && !panel.busy && panel.withdraw === null
    && panel.staysFor !== null && panel.props.vaultRoot === vaultRoot) ?? null;
}

/** No screen shows it, and it stays only until it knows of its agent: what was to be sent went back to the person. */
const onlyRejoins = (panel: KeptPanel) =>
  panel.isRejoining && !panel.seated && !panel.stands && !panel.busy && !panel.held && panel.withdraw === null && panel.left === null;

/** Whether a conversation on show answers, has another message to take up, or runs a command, as far as anybody looked. */
const goesOn = (panel: KeptPanel): boolean => panel.busy || (panel.agentUp && !panel.leftNothing);

/** Whether another conversation still has the folder that the words of `panel` wait for. */
const keepsQueued = ({ key, props: { vaultRoot } }: KeptPanel): boolean => folderBusyFor(key, vaultRoot) !== null
  || panels.some((other) => other.key !== key && other.seated && other.props.vaultRoot === vaultRoot && goesOn(other));

/** The agent whose words wait out of sight until this conversation lets go of the folder. */
function agentThatAwaits(panel: KeptPanel): string | null {
  if (!goesOn(panel)) return null;
  const { key, props: { vaultRoot } } = panel;
  const queued = panels.find((other) => other.key !== key && other.queued && other.props.vaultRoot === vaultRoot);
  return queued ? agentNameOf(queued.props) : null;
}

/** What the panel draws from: its screen's props as the folder now stands, or those left of them once the screen is away. */
export function drawnProps(panel: KeptPanel): AgentTalkPanelProps {
  if (panel.seated) return { ...heldProps(panel.key, panel.props), awaitedBy: agentThatAwaits(panel) };
  const away = awayProps(panel.props);
  if (onlyRejoins(panel)) return { ...away, openingRequest: null };
  if (panel.queued) return keepsQueued(panel) ? { ...away, sessionEnabled: false } : { ...away, sessionEnabled: true, sendsLeftWords: true };
  // One that still has something to send would start its agent beside the conversation that holds the folder.
  return panel.stands && requestWaits(panel) ? heldProps(panel.key, away) : away;
}

export function awayProps(props: AgentTalkPanelProps): AgentTalkPanelProps {
  const away: AgentTalkPanelProps = { ...props, putAway: true };
  for (const name of SCREEN_BOUND) delete away[name];
  return away;
}

/**
 * Another conversation that holds this folder; a newcomer for it starts nothing until it lets go. One
 * at rest holds it only against a newcomer with no agent of its own yet. An empty `key` names a panel
 * the keeper does not hold, which runs beside what goes on out of sight.
 */
export function keptHolder(key: string, vaultRoot: string | null): KeptPanel | null {
  if (!vaultRoot) return null;
  const started = panels.some((panel) => panel.key === key && panel.agentUp);
  return panels.find((panel) => panel.key !== key && panel.props.vaultRoot === vaultRoot
    && (holdsFolder(panel) || (key !== '' && goesOnAway(panel) && (panel.busy || !started)))) ?? null;
}

/** What a panel shows of the conversation that holds its folder; null when that one cannot be ended from it. */
export function folderBusyOf(holder: KeptPanel | null, key = ''): FolderBusy | null {
  if (!holder) return null;
  const screen = chatScreenOf(holder.props);
  const agent = sameDock(holder.key, holder.props.runtimeId, key) ? agentNameOf(holder.props) : null;
  if (!holder.busy && holder.withdraw === null) {
    if (requestWaits(holder)) {
      const stop = () => {
        keptPanels.waitingRequests(holder.key, holder.props.openingRequest ?? null).forEach((waiting) => waiting.settle());
        publish([...panels]);
      };
      return { work: 'working', commands: [], screen, agent, stop };
    }
    const { staysFor } = holder;
    return { work: staysFor?.work ?? null, commands: staysFor?.commands ?? [], screen, agent, stop: () => staysFor?.end(), look: staysFor?.look };
  }
  return holder.stop ? { work: holder.waiting ? 'waiting' : 'working', commands: [], screen, agent, stop: holder.stop } : null;
}

/** What keeps the conversation `key` from its folder: another one the keeper holds, or a turn that runs outside it. */
export function folderBusyFor(key: string, vaultRoot: string | null): FolderBusy | null {
  const kept = keptHolder(key, vaultRoot);
  if (kept) return folderBusyOf(kept, key);
  const turn = folderHolder(key, vaultRoot);
  return turn?.stop ? { work: turn.waiting ? 'waiting' : 'working', commands: [], screen: null, stop: turn.stop } : null;
}

/** Hears of all that `folderBusyFor` reads. */
export function subscribeToFolderBusy(listener: () => void): () => void {
  const stops = [keptPanels.subscribe(listener), folderHolds.subscribe(listener)];
  return () => stops.forEach((stop) => stop());
}

/**
 * The props of a panel as the folder now stands: while another conversation holds that, it starts
 * nothing and its Stop is that one's. Asked for at each draw and never kept, so no panel waits on.
 * A turn that only reads goes on beside the hold, and its panel gives way once it ends.
 */
export function heldProps(key: string, props: AgentTalkPanelProps): AgentTalkPanelProps {
  const folderBusy = keptPanels.isBusy(key) ? null : folderBusyFor(key, props.vaultRoot);
  return folderBusy ? { ...props, sessionEnabled: false, folderBusy } : props;
}

/** The tool of the conversation `folder` keeps out of sight: the one that asks, before one at work, before one at rest. */
export function keptAwayRuntimeId(folder: string): string | null {
  const away = panels.filter((panel) => !panel.seated && panel.props.vaultRoot === folder);
  const kept = away.find((panel) => panel.waiting) ?? away.find((panel) => panel.busy) ?? away[0];
  return kept?.props.runtimeId ?? null;
}

/** Presses the Stop of the turn the conversation runs, on screen or away. */
export function stopConversationTurn(key: string): void {
  const panel = panels.find((candidate) => candidate.key === key);
  if (panel?.busy) panel.stop?.();
}

/** The tool of a conversation left while its card waited, among those `keyOf` names; its screen opens it again. */
export function keptWaitingRuntimeId(keyOf: (runtimeId: string) => string): string | null {
  return panels.find((panel) => !panel.seated && panel.busy && panel.waiting && panel.key === keyOf(panel.props.runtimeId))
    ?.props.runtimeId ?? null;
}

export const keptPanels = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  read: () => panels,
  readNone: () => NONE,
  /** Where a request that fails out of sight, or goes with its dock, is said not to have been sent. */
  sayThrough(say: typeof sayNotSent) {
    sayNotSent = say;
  },
  park(element: HTMLElement | null) {
    parking = element;
    if (element) for (const panel of panels) if (!panel.seated) element.appendChild(panel.node);
  },
  seat(key: string, screenProps: AgentTalkPanelProps, isScreenOnShow: () => boolean = () => true): HTMLDivElement {
    const heldNow = heldProps(key, screenProps);
    settleEndedTurns(key, heldNow);
    ownRequest(key, screenProps);
    replaceCarried(key, screenProps);
    const props = withoutSpent(screenProps);
    const carried = carriedOver(key, props);
    const rest = withoutRivals(key, heldNow, screenProps.sessionEnabled !== false);
    const found = rest.find((panel) => panel.key === key);
    if (found) {
      const own = { ...found, carried: carried ?? found.carried };
      const back = !found.left ? own
        : { ...own, left: null, ...(found.withdraw ? { withdraw: null, stop: null } : { carried: found.props.openingRequest ?? carried }) };
      publish(rest.map((panel) => (panel === found ? { ...back, props: propsFor(back, props), asks: asksOf(screenProps), picked: null, seated: true, stands: false, queued: false, held: false, isScreenOnShow } : panel)));
      found.left?.taken();
      return found.node;
    }
    const panel = { ...newPanel(key, props, true), asks: asksOf(screenProps), carried, isScreenOnShow };
    publish([...rest, { ...panel, props: propsFor(panel, props) }]);
    return panel.node;
  },
  /**
   * Starts a conversation no screen shows, for the request in `props`. From here until its turn runs
   * it holds the folder, and its Stop is `withdraw`; a dock that seats the same key takes it over as
   * it stands. A conversation a screen shows keeps that screen's props, which carry the request.
   */
  hold(key: string, props: AgentTalkPanelProps, withdraw: () => void) {
    settleEndedTurns(key, props);
    const rest = withoutRivals(key, props);
    const found = rest.find((panel) => panel.key === key);
    if (found) {
      // A parked session may have stopped for rest, and starts only as its session turns on: off here, on in `dropLeft`.
      const next = found.seated ? propsFor({ ...found, withdraw }, found.props) : { ...props, sessionEnabled: false };
      publish(rest.map((panel) => (panel === found ? { ...found, props: next, withdraw, stop: withdraw, held: !found.seated } : panel)));
      return;
    }
    const panel = { ...newPanel(key, props, false), withdraw, stop: withdraw, held: true };
    parking?.appendChild(panel.node);
    publish([...rest, panel]);
  },
  /**
   * What a conversation has yet to send, first what it sends first. Not what already goes on from an
   * earlier leave, nor a door's request the panel has shown it could not send.
   */
  waitingRequests(key: string, pressed: OpeningRequest | null): readonly WaitingRequest[] {
    const panel = panels.find((candidate) => candidate.key === key);
    const request = pressed ?? panel?.carried;
    const waiting: WaitingRequest[] = [];
    const goesOn = panel?.left && panel.props.openingRequest?.nonce === request?.nonce;
    if (request?.text && !goesOn && !openingLedger.isSpent(request.nonce) && !openingLedger.showsUnsent(key, request.nonce)) {
      const { nonce, text } = request;
      waiting.push({ kind: 'door', nonce, text, named: openingLedger.nameOf(request), settle: () => takeBack(nonce) });
    }
    const typed = panel?.left ? undefined : typedRequests.get(key);
    if (typed) {
      const { held } = typed;
      waiting.push({ kind: 'typed', text: held.text, named: held.text, settle: () => {
        typedRequests.delete(key);
        typed.takeBack();
        strayWords.add(key, held.runtimeId, [{ held, told: true }]);
      } });
    }
    return waiting;
  },
  /** Whether the conversation has other work, so a message must not say that its agent never started. */
  atWork: (key: string) => atWork(panels.find((panel) => panel.key === key)),
  isBusy: (key: string) => panels.some((panel) => panel.key === key && panel.busy),
  settleRequest: takeBack,
  /** Whether a panel already shows the person that the request was not sent. */
  showsUnsent: (nonce: number) => panels.some((panel) => openingLedger.showsUnsent(panel.key, nonce)),
  /** Whether nothing sends the request as things stand: taken back, or in a panel that shows it could not. */
  isUnsent: (nonce: number) => !openingLedger.isSent(nonce) && (openingLedger.isSpent(nonce)
    || panels.some((panel) => openingLedger.showsUnsent(panel.key, nonce) || panel.broke?.nonce === nonce)),
  /** What an unkept panel of a dock could not send, for the composer that dock shows next. */
  keepWords(key: string, held: HeldRequest) {
    if (key) strayWords.add(key, held.runtimeId, [{ held, told: true }]);
  },
  /**
   * Words that waited for an agent which Atlas ended: they go to the composer of their panel, or of the next one of its
   * dock where that panel is gone, and are named while nobody sees that composer.
   */
  giveWordsBack(key: string, held: HeldRequest): true {
    const panel = panels.find((candidate) => candidate.key === key);
    const told = panel === undefined || !onScreen(panel);
    if (told) sayNotSent?.(held.text, 'beside');
    if (panel) {
      patch(key, { handed: [...panel.handed, { held, told }] });
      return true;
    }
    keptPanels.keepWords(key, held);
    publish(panels);
    return true;
  },
  wordsFor: strayWords.read,
  dropWords: strayWords.drop,
  nameRequest: openingLedger.name,
  isSpent: openingLedger.isSpent,
  /** A request behind a turn that goes on without its screen goes on with it; false when there is no such turn. */
  followLeft(key: string, nonce: number, left: LeftRequest): boolean {
    const panel = panels.find((candidate) => candidate.key === key);
    if (!panel?.busy || !keptAway(panel) || panel.props.openingRequest?.nonce !== nonce) return false;
    patch(key, { left });
    return true;
  },
  /**
   * The screen of a conversation goes while its request waits for the agent: the conversation holds
   * the folder and sends it when the agent is ready, whether or not its dock has seated a panel.
   * False, and nothing kept, for a panel that threw, is on a turn that ends with its screen or holds another host's request,
   * while another conversation holds the folder, or once the app itself goes. Called before `leave`.
   */
  keepLeft(key: string, screenProps: AgentTalkPanelProps, left: LeftRequest): boolean {
    if (parking === null || keptHolder(key, screenProps.vaultRoot) || folderHolder(key, screenProps.vaultRoot)) return false;
    const before = panels.find((panel) => panel.key === key);
    if (before?.broke || before?.busy || (before?.withdraw && !before.left)) return false;
    settleEndedTurns(key, { ...screenProps, sessionEnabled: true });
    const found = panels.find((panel) => panel.key === key);
    const props = found?.carried ? propsFor(found, withoutSpent(screenProps)) : withoutSpent(screenProps);
    const panel = found ?? newPanel(key, props, false);
    const kept = { ...panel, props: leftProps(props, left), withdraw: left.withdraw, stop: left.withdraw, held: true, left };
    if (!found) parking.appendChild(kept.node);
    publish([...withoutRivals(key, kept.props).filter((other) => other !== found), kept]);
    found?.left?.taken();
    return true;
  },
  /** Lets go of a request taken back before its turn ran; a conversation no screen shows ends with it. */
  release(key: string) {
    const panel = panels.find((candidate) => candidate.key === key);
    if (!panel?.withdraw) return;
    if (panel.props.openingRequest) openingLedger.spend(panel.props.openingRequest.nonce);
    if (panel.seated) {
      patch(key, { withdraw: null, stop: null, left: null });
      return;
    }
    panel.node.remove();
    publish(panels.filter((candidate) => candidate !== panel));
  },
  update(key: string, screenProps: AgentTalkPanelProps) {
    const heldNow = heldProps(key, screenProps);
    settleEndedTurns(key, heldNow);
    replaceCarried(key, screenProps);
    const props = withoutSpent(screenProps);
    const rest = withoutRivals(key, heldNow, screenProps.sessionEnabled !== false);
    publish(rest.map((panel) => (panel.key === key ? { ...panel, ...rebuiltFor(panel, props), props: propsFor(panel, props), asks: asksOf(screenProps) } : panel)));
  },
  leave(key: string) {
    const panel = panels.find((candidate) => candidate.key === key);
    if (!panel) return;
    parking?.appendChild(panel.node);
    const queued = panel.picked !== null && panel.picked !== panel.props.runtimeId && typedRequests.has(key) && folderBusyFor(key, panel.props.vaultRoot) !== null;
    patch(key, { seated: false, stands: false, queued, held: queued || panel.held || mayRunAway(panel) });
  },
  /** The screen goes and the seat stays behind the next one: the panel keeps its place, its words and its scroll. */
  standBehind(key: string) {
    const panel = panels.find((candidate) => candidate.key === key);
    if (!panel?.seated) return;
    // A request left while its dock still came in had no session yet, and no screen turns one on now.
    const props = requestWaits(panel) ? { ...panel.props, sessionEnabled: true } : panel.props;
    patch(key, { props, seated: false, stands: true, held: panel.held || mayRunAway(panel) });
  },
  /**
   * A screen is about to send through the conversation `key` without showing it: an agent at rest there
   * ends now, or says which command keeps it. Returns what lets the folder go.
   */
  wantFolder(key: string, folder: string): () => void {
    const asking = Symbol(key);
    wantedFolders.set(asking, { key, folder });
    publish([...panels]);
    return () => {
      wantedFolders.delete(asking);
      publish([...panels]);
    };
  },
  /**
   * Drops the panels left at rest. The keeper calls it once it has committed the panels as they now
   * stand: a seat that leaves and a seat of the same key that mounts in one commit (a screen swap,
   * StrictMode's remount) have both reported by then, so only a panel no screen took back goes.
   */
  dropLeft() {
    prune();
    for (const panel of panels) {
      if (onlyRejoins(panel)) typedRequests.get(panel.key)?.takeBack();
      if (panel.withdraw && !panel.seated && panel.props.sessionEnabled === false) patch(panel.key, { props: propsFor(panel, panel.props) });
    }
  },
  busyReporter(key: string) {
    let reporter = busyReporters.get(key);
    if (!reporter) {
      reporter = (busy, readOnly = false, outlives = false, stop = null, waiting = false, stopping = false) => {
        const before = panels.find((panel) => panel.key === key);
        // Ended while its screen is being left: the person has yet to read it, and its card opens this conversation.
        const endedLeaving = before !== undefined && !busy && mayRunAway(before) && !before.isScreenOnShow();
        patch(key, {
          broke: null,
          busy,
          // What the person left to be sent goes on to its end, whatever the dock does with a turn left running.
          ...(busy && before?.queued ? { queued: false, held: true } : {}),
          ...(before?.seated ? { held: !busy && (before.held || endedLeaving) } : {}),
          readOnly: busy && readOnly,
          outlives: busy && outlives,
          stop: busy ? stop : before?.withdraw ?? null,
          withdraw: busy ? null : before?.withdraw ?? null,
          left: busy && before?.withdraw ? null : before?.left ?? null,
          waiting: busy && waiting,
          waited: busy && (waiting || before?.waited === true),
          answering: busy && !stopping ? before?.answering ?? null : null,
        });
        // The held request went out: a panel rebuilt after an error must not send it again.
        if (busy && before?.withdraw && !before.seated) patch(key, { props: { ...before.props, openingRequest: null } });
        const after = panels.find((panel) => panel.key === key);
        // Kept away only while it waited: once it runs again there, it ends as a turn left running would.
        if (before && after && !after.seated && !after.stands && keptAway(before) && !keptAway(after)) {
          after.node.remove();
          const next = panels.find((panel) => panel.seated && sameDock(key, after.props.runtimeId, panel.key));
          if (next) handOver(after, next.props.runtimeId, next.asks);
          else if (after.answering) sayNotSent?.(after.answering.named, 'closed');
          publish(panels.filter((panel) => panel !== after));
        }
      };
      busyReporters.set(key, reporter);
    }
    return reporter;
  },
  /** Hears the conversation's agent program start and end, and why it stays once its screen was left. */
  agentReporter(key: string) {
    let reporter = agentReporters.get(key);
    if (!reporter) {
      reporter = (agentUp, staysFor = null, isRejoining = false, leftNothing = false) => {
        patch(key, { agentUp, staysFor, isRejoining, leftNothing });
        dropUnkept(key);
      };
      agentReporters.set(key, reporter);
    }
    return reporter;
  },
  sentReporter(key: string) {
    let reporter = sentReporters.get(key);
    if (!reporter) {
      reporter = (nonce) => {
        openingLedger.send(nonce);
        const panel = panels.find((candidate) => candidate.key === key);
        panel?.props.onOpeningRequestSent?.(nonce);
        if (!panel?.left || panel.withdraw) return;
        patch(key, { left: null });
        panel.left.started();
      };
      sentReporters.set(key, reporter);
    }
    return reporter;
  },
  /** Hears each turn begin, before the door's request it answers is reported sent and loses its name. */
  turnReporter(key: string) {
    let reporter = turnReporters.get(key);
    if (!reporter) {
      reporter = (start) => {
        const props = panels.find((panel) => panel.key === key)?.props;
        const request = props?.openingRequest?.text === start.text ? props.openingRequest : null;
        const named = request ? openingLedger.nameOf(request) : start.text;
        patch(key, { answering: { named, request } });
        return props?.onTurnStarted?.(start) ?? null;
      };
      turnReporters.set(key, reporter);
    }
    return reporter;
  },
  /** Hears that the agent did not take a request after all. */
  unsentReporter(key: string) {
    let reporter = unsentReporters.get(key);
    if (!reporter) {
      const own = (nonce: number) => {
        // A panel that has gone reports late: its turn ended with it, and the request may be the next tool's.
        if (unsentReporters.get(key) !== own) return;
        panels.find((panel) => panel.key === key)?.props.onOpeningRequestUnsent?.(nonce);
      };
      reporter = own;
      unsentReporters.set(key, own);
    }
    return reporter;
  },
  /** The person picks another tool in the conversation, which is the one way a request goes to it. */
  toolPicker(key: string) {
    let picker = toolPickers.get(key);
    if (!picker) {
      picker = (runtimeId) => {
        patch(key, { picked: runtimeId });
        panels.find((panel) => panel.key === key)?.props.onRuntimeChange?.(runtimeId);
      };
      toolPickers.set(key, picker);
    }
    return picker;
  },
  /** Hears what the person typed for a starting agent, and null once nothing will send it. */
  typedReporter(key: string) {
    let reporter = typedReporters.get(key);
    if (!reporter) {
      reporter = (held, takeBackTyped = () => {}) => {
        if (held) {
          typedRequests.set(key, { held, takeBack: takeBackTyped });
          return;
        }
        const returned = typedRequests.get(key);
        typedRequests.delete(key);
        const panel = panels.find((candidate) => candidate.key === key);
        if (!returned || !panel) return;
        if (panel.left && !panel.seated) panel.left.unsent();
        else handWords(panel, returned.held);
        if (!panel.queued) return;
        patch(key, { queued: false, held: false });
        dropUnkept(key);
      };
      typedReporters.set(key, reporter);
    }
    return reporter;
  },
  /** Hears that a typed request went out, or that the panel put it back in its composer itself. */
  typedSettledReporter(key: string) {
    let reporter = typedSettledReporters.get(key);
    if (!reporter) {
      reporter = () => {
        typedRequests.delete(key);
      };
      typedSettledReporters.set(key, reporter);
    }
    return reporter;
  },
  /** Hears which of the words handed to the panel its composer holds now. */
  handedDropper(key: string) {
    let dropper = handedDroppers.get(key);
    if (!dropper) {
      dropper = (inBox) => {
        const handed = panels.find((panel) => panel.key === key)?.handed ?? [];
        const left = handed.filter(({ held }) => !inBox.includes(held));
        if (left.length < handed.length) patch(key, { handed: left });
      };
      handedDroppers.set(key, dropper);
    }
    return dropper;
  },
  /** Hears that the person stopped the connection a door's request waited on, and when they moved on from it (`over`). */
  stopReporter(key: string) {
    let reporter = stopReporters.get(key);
    if (!reporter) {
      reporter = (nonce, over = false) => {
        if (openingLedger.isSpent(nonce)) return;
        if (!over) {
          openingLedger.stop(key, nonce);
          announce();
          return;
        }
        if (!openingLedger.stopped(key, nonce)) return;
        const host = panels.find((panel) => panel.key === key)?.props;
        takeBack(nonce);
        host?.onOpeningRequestUnsent?.(nonce);
      };
      stopReporters.set(key, reporter);
    }
    return reporter;
  },
  /** Hears that a door's request could not be sent, and null once the agent is starting for it again. */
  stuckReporter(key: string) {
    let reporter = stuckReporters.get(key);
    if (!reporter) {
      reporter = (nonce) => {
        if (nonce === null) {
          openingLedger.retry(key);
          announce();
          return;
        }
        openingLedger.fail(key, nonce);
        announce();
        const panel = panels.find((candidate) => candidate.key === key);
        if (panel?.left) {
          panel.left.unsent();
          return;
        }
        const request = panel?.props.openingRequest;
        if (!panel || request?.nonce !== nonce || onScreen(panel)) return;
        const named = openingLedger.nameOf(request);
        if (!takeBack(nonce)) return;
        sayNotSent?.(named, atWork(panel) ? 'beside' : 'alone');
        panel.props.onOpeningRequestUnsent?.(nonce);
      };
      stuckReporters.set(key, reporter);
    }
    return reporter;
  },
  /**
   * A panel's body threw: its process ends with it and nothing in it reports again, so its turn, or
   * the request it was held for, ends here as failed; a request it had not sent yet is reported
   * unsent, marked for the one screen that shows that failure. A screen that shows the panel keeps it.
   */
  crashed(key: string) {
    const panel = panels.find((candidate) => candidate.key === key);
    if (!panel) return;
    const request = panel.props.openingRequest;
    const typed = typedRequests.get(key);
    // On screen the failure stands there. Away, a fix has its row, and a turn that outlives its screen the card of a host that hears its end.
    const hasPlace = panel.seated || panel.props.fixId || (panel.outlives && panel.props.onTurnEnded);
    const unseen = panel.busy && !hasPlace ? panel.answering : panel.queued && typed ? { named: typed.held.text } : null;
    typedRequests.delete(key);
    if (panel.busy || panel.withdraw) {
      panel.props.onTurnEnded?.({ ended: 'failed', agentText: '', panelGone: true });
    } else if (request && !openingLedger.isSpent(request.nonce)) {
      panel.props.onOpeningRequestUnsent?.(request.nonce, true);
    }
    patch(key, { broke: { nonce: request?.nonce ?? null }, busy: false, agentUp: false, isRejoining: false, readOnly: false, outlives: false, stop: null, waiting: false, waited: false, answering: null, held: false, queued: false, withdraw: null, left: null,
      handed: typed && !panel.left ? [...panel.handed, { held: typed.held, told: false }] : panel.handed });
    if (panel.left && request) openingLedger.spend(request.nonce);
    prune();
    panel.left?.unsent();
    if (unseen) sayNotSent?.(unseen.named, 'closed');
  },
  reset() {
    const connecting = panels.flatMap((panel) => panel.withdraw ?? []);
    for (const panel of panels) panel.node.remove();
    typedRequests.clear();
    panels = panels.map((panel) => ({ ...panel, left: null, handed: [] }));
    publish(NONE);
    strayWords.clear();
    connecting.forEach((withdraw) => withdraw());
  },
};
