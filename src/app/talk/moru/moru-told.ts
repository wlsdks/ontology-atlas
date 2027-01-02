import { howLastTurnEnded, readTalkTrouble, turnIdOf } from '@/features/agent-talk';
import type { MoruStop } from '@/features/moru';
import type { TalkSessionTold } from '@/widgets/agent-talk-panel';


/** What the app's talk told last, kept outside its panel, which is gone while Moru stands for it. */
export interface MoruTold {
  folder: string | null;
  running: { startedAt: number; newestStepAt: number } | null;
  /** Changes with each thing the agent is seen to do. */
  stepKey: string | null;
  /** The newest end of a turn nobody has read. */
  ended: { key: string; turnId: string | null; stop: MoruStop | null } | null;
  /** When a turn of this app's own talk last ended, read or not. */
  lastEndMs: number | null;
  /** The ends of the built-in agent's turns the person has read, by key. */
  readBuiltIn: ReadonlySet<string>;
}

export const NOTHING_TOLD: MoruTold = { folder: null, running: null, stepKey: null, ended: null, lastEndMs: null, readBuiltIn: new Set() };

const stepOf = ({ sessionId, events }: TalkSessionTold): string => {
  const last = events.at(-1);
  if (!last) return `${sessionId}:0`;
  return `${sessionId}:${events.length}:${last.id}:${last.kind === 'tool' ? last.status : last.text.length}`;
};

/** The talk after what its panel told; null is a panel that is gone. Linear in the last request's repeats, else constant time. */
export function afterTold(was: MoruTold, folder: string, told: TalkSessionTold | null, nowMs: number): MoruTold {
  const before = was.folder === folder ? was : { ...NOTHING_TOLD, folder, readBuiltIn: was.readBuiltIn };
  if (told === null) return before.running ? { ...before, running: null, stepKey: null, lastEndMs: nowMs } : before;
  if (told.status === 'thinking') {
    const stepKey = stepOf(told);
    if (before.running && before.stepKey === stepKey) return before;
    return { ...before, running: { startedAt: before.running?.startedAt ?? nowMs, newestStepAt: nowMs }, stepKey, ended: null };
  }
  if (!before.running) return before;
  return { ...before, running: null, stepKey: null, lastEndMs: nowMs, ended: { key: `${told.sessionId}:${nowMs}`, turnId: turnIdOf(told.events), stop: stopOf(told) } };
}

const TOLD_TROUBLE: Partial<Record<ReturnType<typeof readTalkTrouble>['kind'], MoruStop>> = {
  limit: 'limit', auth: 'signIn', talkOpen: 'launch', exited: 'exited',
};

function stopOf({ status, sessionId, events, error }: TalkSessionTold): MoruStop | null {
  const how = howLastTurnEnded(sessionId, events);
  if (how === 'stopped' || how === 'refused') return how;
  if (error !== null) return TOLD_TROUBLE[readTalkTrouble(error).kind] ?? 'other';
  return status === 'exited' ? 'exited' : how === 'failed' || how === 'no-model' || how === 'folder-left' || how === 'cut-off' || status === 'error' ? 'notWhole' : null;
}

function createMoruTold() {
  let told: MoruTold = NOTHING_TOLD;
  const listeners = new Set<() => void>();
  const keep = (next: MoruTold) => {
    if (next === told) return;
    told = next;
    listeners.forEach((listener) => listener());
  };
  return {
    read: () => told,
    readServer: () => NOTHING_TOLD,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hear: (folder: string, session: TalkSessionTold | null) => keep(afterTold(told, folder, session, Date.now())),
    /** The person has the talk before them. */
    markRead: () => keep(told.ended ? { ...told, ended: null } : told),
    markBuiltInRead: (key: string) => keep(told.readBuiltIn.has(key) ? told : { ...told, readBuiltIn: new Set(told.readBuiltIn).add(key) }),
    builtInEnded: () => keep({ ...told, lastEndMs: Date.now() }),
  };
}

/** The app's own talk. */
export const moruTold = createMoruTold();

const ofPages = new Map<string, typeof moruTold>();
const ofNone = createMoruTold();

/** What the conversation a page docks told, by its name; it is one of a few for each folder opened. */
export function moruToldOf(conversation: string | null): typeof moruTold {
  if (conversation === null) return ofNone;
  const known = ofPages.get(conversation);
  if (known) return known;
  const made = createMoruTold();
  ofPages.set(conversation, made);
  return made;
}
