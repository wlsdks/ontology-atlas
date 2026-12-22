import type { AcpChatPanelProps, OpeningRequest } from '../ui/chat-panel/chat-panel-props';

/** A request its conversation has yet to send; `nonce` is null for one the person typed there. */
export interface WaitingRequest {
  nonce: number | null;
  text: string;
}

/** What the host of a request hears once the screen it was pressed on has gone; one of these ends it. */
export interface LeftRequest {
  /** The person takes it back: the host ends its run and calls `release`. */
  withdraw: () => void;
  started: () => void;
  /** A screen shows the conversation again, so the request is that screen's. */
  taken: () => void;
  /** The agent did not start, and nothing tries again. */
  unsent: () => void;
}

export interface KeptPanel {
  key: string;
  props: AcpChatPanelProps;
  node: HTMLDivElement;
  seated: boolean;
  busy: boolean;
  readOnly: boolean;
  outlives: boolean;
  stop: (() => void) | null;
  /** The turn stands on a permission card: paused until the person answers it on its screen. */
  waiting: boolean;
  /** The turn has stood on such a card, so it holds the folder until it ends, answered or not. */
  waited: boolean;
  held: boolean;
  /**
   * Takes back a request held for an agent that is still connecting; null once its turn runs. Until
   * then the panel is not busy, yet it holds the folder and stays with no screen.
   */
  withdraw: (() => void) | null;
  /** Set with `withdraw` for a request whose screen has gone. */
  left: LeftRequest | null;
  /** Set from a throw until the panel reports again, with the request it had then. */
  broke: { nonce: number | null } | null;
  /** How many times a new request has rebuilt a panel that threw. */
  round: number;
}

export type BusyReporter = (
  busy: boolean, readOnly?: boolean, outlives?: boolean, stop?: (() => void) | null, waiting?: boolean,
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
] as const satisfies ReadonlyArray<keyof AcpChatPanelProps>;

let panels: readonly KeptPanel[] = NONE;
let parking: HTMLElement | null = null;
const listeners = new Set<() => void>();
const busyReporters = new Map<string, BusyReporter>();
const sentReporters = new Map<string, (nonce: number) => void>();
const typedReporters = new Map<string, (text: string | null) => void>();
const stuckReporters = new Map<string, (nonce: number | null) => void>();
/** What the person typed in each panel for an agent that is still starting. */
const typedRequests = new Map<string, string>();
/** The request each panel shows it could not send. */
const stuckRequests = new Map<string, number>();
/** Requests sent or taken back: a host may go on passing one, to this panel or to the next tool's. */
const spentRequests = new Set<number>();

function publish(next: readonly KeptPanel[]) {
  panels = next;
  for (const map of [busyReporters, sentReporters, typedReporters, stuckReporters, typedRequests, stuckRequests]) {
    for (const key of map.keys()) if (!next.some((panel) => panel.key === key)) map.delete(key);
  }
  listeners.forEach((listener) => listener());
}

function patch(key: string, change: Partial<KeptPanel>) {
  if (!panels.some((panel) => panel.key === key)) return;
  publish(panels.map((panel) => (panel.key === key ? { ...panel, ...change } : panel)));
}

/** Whether a turn may keep running once its screen is gone, and so also be answered from another one. */
export function turnRunsAway(
  parksTurns: AcpChatPanelProps['parksTurns'],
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

/**
 * Whether a panel stays once its screen is gone. A turn waiting on its card runs nothing until the
 * person answers it, so it waits whatever `parksTurns` says.
 */
function keptAway(panel: KeptPanel): boolean {
  return panel.held || panel.withdraw !== null || mayRunAway(panel) || (panel.busy && panel.waiting);
}

function prune() {
  const kept = panels.filter((panel) => panel.seated || keptAway(panel));
  if (kept.length === panels.length) return;
  for (const panel of panels) if (!kept.includes(panel)) panel.node.remove();
  publish(kept);
}

function readsOnly(panel: KeptPanel): boolean {
  return panel.busy && panel.readOnly;
}

function withoutRivals(key: string, props: AcpChatPanelProps): readonly KeptPanel[] {
  if (props.sessionEnabled === false) return panels;
  return panels.filter((panel) => {
    const rival = panel.key !== key && !panel.seated && !readsOnly(panel) && !holdsFolder(panel)
      && (!panel.busy || panel.props.vaultRoot === props.vaultRoot);
    if (rival) panel.node.remove();
    return !rival;
  });
}

/** A screen's new request rebuilds a panel that threw: nothing else would send it. A held one keeps the failure. */
function rebuiltFor(panel: KeptPanel, props: AcpChatPanelProps): Partial<KeptPanel> {
  const nonce = props.openingRequest?.nonce;
  if (!panel.broke || panel.withdraw !== null || nonce === undefined || nonce === panel.broke.nonce) return {};
  return { broke: null, round: panel.round + 1 };
}

/** A request held for a connecting agent goes on under a dock whose own session is not on yet. */
function propsFor(panel: KeptPanel, props: AcpChatPanelProps): AcpChatPanelProps {
  return panel.withdraw === null ? props : { ...props, sessionEnabled: true };
}

function withoutSpent(props: AcpChatPanelProps): AcpChatPanelProps {
  return props.openingRequest && spentRequests.has(props.openingRequest.nonce) ? { ...props, openingRequest: null } : props;
}

/** The props of the screen that went, telling the request's host what becomes of it. */
function leftProps(props: AcpChatPanelProps, left: LeftRequest): AcpChatPanelProps {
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

function newPanel(key: string, props: AcpChatPanelProps, seated: boolean): KeptPanel {
  const node = document.createElement('div');
  node.className = 'contents';
  node.dataset.keptAgentPanel = key;
  return {
    key, props, node, seated, busy: false, readOnly: false, outlives: false, stop: null, waiting: false, waited: false, held: false, withdraw: null, left: null,
    broke: null, round: 0,
  };
}

export function awayProps(props: AcpChatPanelProps): AcpChatPanelProps {
  const away: AcpChatPanelProps = { ...props, putAway: true };
  for (const name of SCREEN_BOUND) delete away[name];
  return away;
}

/** Another conversation's turn holding this folder; a newcomer for it starts nothing until it ends. */
export function folderHolder(key: string, vaultRoot: string | null): KeptPanel | null {
  if (!vaultRoot) return null;
  return panels.find((panel) => panel.key !== key && holdsFolder(panel) && panel.props.vaultRoot === vaultRoot) ?? null;
}

export function keptAwayRuntimeId(): string | null {
  return panels.find((panel) => !panel.seated)?.props.runtimeId ?? null;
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
  park(element: HTMLElement | null) {
    parking = element;
    if (element) for (const panel of panels) if (!panel.seated) element.appendChild(panel.node);
  },
  seat(key: string, screenProps: AcpChatPanelProps): HTMLDivElement {
    const props = withoutSpent(screenProps);
    const rest = withoutRivals(key, props);
    const found = rest.find((panel) => panel.key === key);
    if (found) {
      const back = found.left ? { ...found, withdraw: null, stop: null, left: null } : found;
      publish(rest.map((panel) => (panel === found ? { ...back, props: propsFor(back, props), seated: true, held: false } : panel)));
      found.left?.taken();
      return found.node;
    }
    const panel = newPanel(key, props, true);
    publish([...rest, panel]);
    return panel.node;
  },
  /**
   * Starts a conversation no screen shows, for the request in `props`. From here until its turn runs
   * it holds the folder, and its Stop is `withdraw`; a dock that seats the same key takes it over as
   * it stands. A conversation a screen shows keeps that screen's props, which carry the request.
   */
  hold(key: string, props: AcpChatPanelProps, withdraw: () => void) {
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
   * What a conversation's panel would lose by going now: nothing once its turn runs, once it has shown
   * that it could not send, or while the request goes on from an earlier leave.
   */
  waitingRequest(key: string, request: OpeningRequest | null): WaitingRequest | null {
    const panel = panels.find((candidate) => candidate.key === key);
    if (panel?.busy || (panel?.left && (!request || panel.props.openingRequest?.nonce === request.nonce))) return null;
    if (request?.text && !spentRequests.has(request.nonce) && stuckRequests.get(key) !== request.nonce) {
      return { nonce: request.nonce, text: request.text };
    }
    const typed = typedRequests.get(key);
    return typed === undefined ? null : { nonce: null, text: typed };
  },
  /**
   * The screen of a conversation goes while its request waits for the agent: the conversation holds
   * the folder and sends it when the agent is ready, whether or not its dock has seated a panel. False, and nothing kept, while another conversation holds the folder or once the app itself
   * goes. Called before `leave`.
   */
  keepLeft(key: string, screenProps: AcpChatPanelProps, left: LeftRequest): boolean {
    const props = withoutSpent(screenProps);
    if (parking === null || folderHolder(key, props.vaultRoot)) return false;
    const found = panels.find((panel) => panel.key === key);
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
    if (panel.props.openingRequest) spentRequests.add(panel.props.openingRequest.nonce);
    if (panel.seated) {
      patch(key, { withdraw: null, stop: null, left: null });
      return;
    }
    panel.node.remove();
    publish(panels.filter((candidate) => candidate !== panel));
  },
  update(key: string, screenProps: AcpChatPanelProps) {
    const props = withoutSpent(screenProps);
    const rest = withoutRivals(key, props);
    publish(rest.map((panel) => (panel.key === key ? { ...panel, ...rebuiltFor(panel, props), props: propsFor(panel, props) } : panel)));
  },
  leave(key: string) {
    const panel = panels.find((candidate) => candidate.key === key);
    if (!panel) return;
    parking?.appendChild(panel.node);
    patch(key, { seated: false, held: mayRunAway(panel) });
  },
  /**
   * Drops the panels left at rest. The keeper calls it once it has committed the panels as they now
   * stand: a seat that leaves and a seat of the same key that mounts in one commit (a screen swap,
   * StrictMode's remount) have both reported by then, so only a panel no screen took back goes.
   */
  dropLeft() {
    prune();
    for (const panel of panels) {
      if (panel.withdraw && !panel.seated && panel.props.sessionEnabled === false) patch(panel.key, { props: propsFor(panel, panel.props) });
    }
  },
  busyReporter(key: string) {
    let reporter = busyReporters.get(key);
    if (!reporter) {
      reporter = (busy, readOnly = false, outlives = false, stop = null, waiting = false) => {
        const before = panels.find((panel) => panel.key === key);
        patch(key, {
          broke: null,
          busy,
          readOnly: busy && readOnly,
          outlives: busy && outlives,
          stop: busy ? stop : before?.withdraw ?? null,
          withdraw: busy ? null : before?.withdraw ?? null,
          left: busy ? null : before?.left ?? null,
          waiting: busy && waiting,
          waited: busy && (waiting || before?.waited === true),
        });
        // The held request went out: a panel rebuilt after an error must not send it again.
        if (busy && before?.withdraw && !before.seated) patch(key, { props: { ...before.props, openingRequest: null } });
        const after = panels.find((panel) => panel.key === key);
        // Kept away only while it waited: once it runs again there, it ends as a turn left running would.
        if (before && after && !after.seated && keptAway(before) && !keptAway(after)) {
          after.node.remove();
          publish(panels.filter((panel) => panel !== after));
        }
      };
      busyReporters.set(key, reporter);
    }
    return reporter;
  },
  sentReporter(key: string) {
    let reporter = sentReporters.get(key);
    if (!reporter) {
      reporter = (nonce) => {
        spentRequests.add(nonce);
        panels.find((panel) => panel.key === key)?.props.onOpeningRequestSent?.(nonce);
      };
      sentReporters.set(key, reporter);
    }
    return reporter;
  },
  typedReporter(key: string) {
    let reporter = typedReporters.get(key);
    if (!reporter) {
      reporter = (text) => {
        const waited = typedRequests.has(key);
        if (text !== null) typedRequests.set(key, text);
        else typedRequests.delete(key);
        const panel = panels.find((candidate) => candidate.key === key);
        if (waited && text === null && !panel?.props.openingRequest) panel?.left?.unsent();
      };
      typedReporters.set(key, reporter);
    }
    return reporter;
  },
  stuckReporter(key: string) {
    let reporter = stuckReporters.get(key);
    if (!reporter) {
      reporter = (nonce) => {
        if (nonce === null) {
          stuckRequests.delete(key);
          return;
        }
        stuckRequests.set(key, nonce);
        panels.find((panel) => panel.key === key)?.left?.unsent();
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
    if (panel.busy || panel.withdraw) {
      panel.props.onTurnEnded?.({ ended: 'failed', agentText: '', panelGone: true });
    } else if (request && !spentRequests.has(request.nonce)) {
      panel.props.onOpeningRequestUnsent?.(request.nonce, true);
    }
    patch(key, { broke: { nonce: request?.nonce ?? null }, busy: false, readOnly: false, outlives: false, stop: null, waiting: false, waited: false, held: false, withdraw: null, left: null });
    if (panel.left && request) spentRequests.add(request.nonce);
    prune();
    panel.left?.unsent();
  },
  reset() {
    const connecting = panels.flatMap((panel) => panel.withdraw ?? []);
    for (const panel of panels) panel.node.remove();
    busyReporters.clear();
    sentReporters.clear();
    publish(NONE);
    connecting.forEach((withdraw) => withdraw());
  },
};
