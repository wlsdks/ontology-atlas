import type { AgentToolApproval, AgentTurn } from '@/features/vault-agent';
import { folderHolds, folderWriter } from '@/shared/lib/agent-chat/folder-holds';
import { runningTurns } from '@/shared/lib/agent-chat/running-turns';
import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';
import { closeVaultAgentTools } from '@/shared/lib/llm-connection/tauri-vault-agent-tools';

import { agentName } from './agent-name';

/**
 * The built-in agent's conversations, one for each folder, kept beside the pages so that a turn and
 * its card outlive the screen they were asked on. A page draws what is here and sends what the
 * person does; only a press or a permission taken back ends a turn.
 */

/** What this conversation wrote, in the units the header counts. */
export interface AgentSessionSummary {
  concepts: number;
  relations: number;
}

/** Who answers and where what is read goes. `localEndpoint` is set only for the `local` provider. */
export interface AgentConnection {
  provider: ConnectionProvider;
  localEndpoint: { baseUrl: string; model: string } | null;
}

export interface Conversation {
  /** The undo store keys its restore points by it, and the app its tool server. */
  id: string;
  connection: AgentConnection | null;
  /** Whether the person accepted the consent sheet for this folder and `connection`. */
  accepted: boolean;
  turns: readonly AgentTurn[];
  approval: AgentToolApproval | null;
  /** Null while no turn runs. */
  runStartedAt: number | null;
  sessionSummary: AgentSessionSummary;
  /** Why this conversation's writes have no undo, when the snapshot could not be taken. */
  undoUnavailable: string | null;
  /** Whether the person left the panel open, which leaving the page does not change. */
  leftOpen: boolean;
}

interface Kept {
  shown: Conversation;
  /** The turn that runs now; aborting it is how it ends early. */
  running: AbortController | null;
  /** Every turn whose last write has not landed, a stopped one included. */
  unsettled: Set<AbortController>;
  applying: boolean;
  endForFolder: () => void;
  /** The app may hold a tool server for this conversation. */
  hasTools: boolean;
  viewers: number;
}

const blank = (id: string) => ({
  id,
  turns: [],
  approval: null,
  runStartedAt: null,
  sessionSummary: { concepts: 0, relations: 0 },
  undoUnavailable: null,
});

const NO_CONVERSATION: Conversation = { ...blank(''), connection: null, accepted: false, leftOpen: false };

const kept = new Map<string, Kept>();
const listeners = new Set<() => void>();

function keptIn(folder: string): Kept {
  const found = kept.get(folder);
  if (found) return found;
  const made: Kept = { shown: { ...NO_CONVERSATION, id: crypto.randomUUID() }, running: null, unsettled: new Set(), applying: false, endForFolder: () => conversations.endForFolder(folder), hasTools: false, viewers: 0 };
  kept.set(folder, made);
  return made;
}

export const holdKey = (folder: string | null): string => `built-in:${folder}`;

/** The conversation, as Monitor and Needs you know it, whether it works or waits. */
export const conversationKey = (id: string): string => `built-in:${id}`;

const cardWaits = (entry: Kept): boolean => entry.shown.approval?.status === 'pending';

/**
 * A turn holds its folder until its last write landed, and a card for as long as it waits: the app
 * keeps the card's write, so one press can still land it, over whatever another agent wrote since.
 */
function tellHolds(): void {
  folderHolds.tell('built-in', [...kept].filter(([, entry]) => isWriting(entry)).map(([folder, entry]) => ({
    key: holdKey(folder), folder, waiting: entry.unsettled.size === 0 && cardWaits(entry), stop: entry.endForFolder, yields: false,
  })));
}

function tellRunning(): void {
  runningTurns.tell([...kept].flatMap(([folder, { shown }]) => (shown.runStartedAt === null ? [] : [{
    conversation: conversationKey(shown.id), agent: agentName(shown.connection), folder, startedAtMs: shown.runStartedAt, stop: () => conversations.stop(folder),
  }])));
}

function show(entry: Kept, change: Partial<Conversation>): void {
  entry.shown = { ...entry.shown, ...change };
  tellHolds();
  tellRunning();
  for (const listener of listeners) listener();
}

type WentBecause = AgentToolApproval['wentBecause'];

const withoutPendingCard = (approval: AgentToolApproval | null, wentBecause?: WentBecause): AgentToolApproval | null =>
  approval?.status === 'pending' ? { ...approval, status: 'cancelled', wentBecause } : approval;

/** Ends the conversation's tool server, which also forgets the writes a card holds. */
function closeTools(entry: Kept): void {
  if (!entry.hasTools) return;
  entry.hasTools = false;
  void closeVaultAgentTools(entry.shown.id);
}

const isAtWork = (entry: Kept): boolean => entry.running !== null || entry.applying || cardWaits(entry);

const isWriting = (entry: Kept): boolean => entry.unsettled.size > 0 || isAtWork(entry);

function restUnseen(entry: Kept): void {
  if (entry.viewers === 0 && !isWriting(entry)) closeTools(entry);
}

function stopTurn(entry: Kept): void {
  if (!entry.running) return;
  entry.running.abort();
  entry.running = null;
  show(entry, { runStartedAt: null });
}

function takeBack(entry: Kept, because: WentBecause): void {
  stopTurn(entry);
  closeTools(entry);
  show(entry, { accepted: false, approval: withoutPendingCard(entry.shown.approval, because) });
}

/** The connection as one string; a turn and a consent are for exactly one. */
export function connectionKey(connection: AgentConnection | null): string | null {
  return connection && JSON.stringify([connection.provider, connection.localEndpoint?.model, connection.localEndpoint?.baseUrl]);
}

export const conversations = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  read: (folder: string | null): Conversation => (folder === null ? undefined : kept.get(folder)?.shown) ?? NO_CONVERSATION,
  /** Changes what the folder shows, unless `id` is no longer its conversation. */
  change(folder: string, id: string, change: (now: Conversation) => Partial<Conversation>): void {
    const entry = kept.get(folder);
    if (entry?.shown.id === id) show(entry, change(entry.shown));
  },
  /** Counts a page that draws the conversation; the tool server rests once the last one goes. */
  view(folder: string): () => void {
    const entry = keptIn(folder);
    entry.viewers += 1;
    return () => {
      entry.viewers -= 1;
      restUnseen(entry);
    };
  },
  /** The connection the page would send to. Another one ends the turn and asks for consent again. */
  connect(folder: string, connection: AgentConnection | null): void {
    const entry = keptIn(folder);
    if (connectionKey(entry.shown.connection) === connectionKey(connection)) return;
    takeBack(entry, 'answerer');
    show(entry, { connection });
  },
  /** Takes the connection the sheet named, so a press that lands after a switch accepts nothing. */
  accept(folder: string, sheetNamed: string): void {
    const entry = keptIn(folder);
    if (connectionKey(entry.shown.connection) === sheetNamed) show(entry, { accepted: true });
  },
  leaveOpen(folder: string, leftOpen: boolean): void {
    show(keptIn(folder), { leftOpen });
  },
  /** Starts `turn`; null without the person's consent, and while a turn or an Apply runs, here or in another conversation of the folder. */
  begin(folder: string, turn: AgentTurn): AbortController | null {
    const entry = keptIn(folder);
    if (!entry.shown.accepted || entry.running || entry.applying || folderWriter(holdKey(folder), folder)) return null;
    entry.running = new AbortController();
    entry.unsettled.add(entry.running);
    entry.hasTools = true;
    show(entry, {
      approval: withoutPendingCard(entry.shown.approval),
      turns: [...entry.shown.turns, turn],
      runStartedAt: Date.now(),
    });
    return entry.running;
  },
  end(folder: string, ended: AbortController): void {
    const entry = kept.get(folder);
    if (!entry) return;
    entry.unsettled.delete(ended);
    if (entry.running === ended) entry.running = null;
    show(entry, { runStartedAt: entry.running && entry.shown.runStartedAt });
    restUnseen(entry);
  },
  /** Marks the waiting card as being applied and returns it; null when none waits or something runs. */
  beginApply(folder: string): AgentToolApproval | null {
    const entry = keptIn(folder);
    const { approval } = entry.shown;
    if (approval?.status !== 'pending' || entry.running || entry.applying) return null;
    entry.applying = true;
    show(entry, { approval: { ...approval, status: 'applying' } });
    return approval;
  },
  endApply(folder: string, applied: AgentToolApproval, failures: NonNullable<AgentToolApproval['failures']>): void {
    const entry = kept.get(folder);
    if (!entry) return;
    entry.applying = false;
    if (entry.shown.approval?.id === applied.id) {
      show(entry, { approval: { ...applied, ...(failures.length > 0 ? { status: 'failed', failures } : { status: 'applied' }) } });
    }
    restUnseen(entry);
  },
  cancelCard(folder: string, because?: WentBecause): void {
    const entry = keptIn(folder);
    show(entry, { approval: withoutPendingCard(entry.shown.approval, because) });
    restUnseen(entry);
  },
  /** The Stop another conversation of the folder offers: nothing of this one may write any more. */
  endForFolder(folder: string): void {
    conversations.stop(folder);
    conversations.cancelCard(folder, 'stopped');
  },
  /** The person's Stop: the turn ends, and a card that already waits stays. */
  stop(folder: string): void {
    const entry = kept.get(folder);
    if (entry) stopTurn(entry);
  },
  /** The folder or connection may no longer be used: the turn ends, its card is cancelled, consent is asked again. */
  withdraw(folder: string, because: WentBecause = 'permission'): void {
    const entry = kept.get(folder);
    if (entry) takeBack(entry, because);
  },
  withdrawAllBut(folder: string | null): void {
    for (const [other, entry] of kept) if (other !== folder) takeBack(entry, 'permission');
  },
  /** Withdraws the folder's conversation, or every one, and leaves nothing of what was said. */
  forget(folder: string | null): void {
    for (const [name, entry] of kept) {
      if (folder !== null && name !== folder) continue;
      takeBack(entry, 'permission');
      show(entry, blank(crypto.randomUUID()));
    }
  },
  /** A turn runs, an Apply runs or a card waits. */
  isAtWork(folder: string): boolean {
    const entry = kept.get(folder);
    return entry !== undefined && isAtWork(entry);
  },
  /** Whether a page that opens on this folder shows the conversation at once. */
  comesBack(folder: string): boolean {
    const entry = kept.get(folder);
    return entry !== undefined && (isAtWork(entry) || (entry.shown.leftOpen && entry.shown.turns.length > 0));
  },
  reset(): void {
    conversations.forget(null);
    kept.clear();
    tellHolds();
    tellRunning();
  },
};
