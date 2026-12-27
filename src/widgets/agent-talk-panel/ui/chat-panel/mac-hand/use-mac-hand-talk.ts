import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { recordsByTurn, stopHand, useAppInSentence, useHandState, type HandAnswer, type HandAsk, type HandAtWork, type HandRecord, type TurnOfRecords } from '@/features/mac-hand';
import { howLastTurnEnded, isHandTool, type TalkEvent } from '@/features/agent-talk';
import { compareText } from '@/shared/lib/locale-text/text-order';
import { sleep } from '@/shared/lib/scheduling/sleep';

import type { SessionState } from '../chat-panel-props';

/** Stop waits this long for the hand before it ends the turn anyway. */
const HAND_STOPS_WITHIN_MS = 1000;
const NO_CALLS: ReadonlySet<string> = new Set();
const NO_RECORDS: ReadonlyMap<string, readonly HandRecord[]> = new Map();

interface MacHandTalkOptions {
  /** Whether this chat can have the hand at all: another agent's, a terminal's and a fix's cannot. */
  canHave: boolean;
  /** What its agent was given as it was opened. `null` before that. */
  hand: SessionState['talk']['hand'];
  sessionId: string | null;
  events: SessionState['events'];
  busy: boolean;
  status: SessionState['status'];
  /** Something else has the turn or the folder, so a line of Atlas's own waits. */
  isHeld: boolean;
  lastUserEventId: string | null;
  send: (text: string, shown?: string, author?: 'person' | 'app') => Promise<boolean>;
  onWordsBack: (words: string) => void;
}

interface OwnLine {
  text: string;
  /** The messages before it: once the person has written one more, what Atlas had to say is past. */
  after: number;
  /** The conversation it is for. */
  of: string | null;
  /** How often the hand was turned off before it. */
  offs: number;
  /** The calls of the hand before it: once one more was let through, the agent went on by itself. */
  calls: ReadonlySet<string>;
}

const handCallsIn = (events: readonly TalkEvent[]) => events.filter((event) => event.kind === 'tool' && isHandTool(event.title));
/** As the hand answers a call it refuses because of the person's own Stop or Off. */
const WAS_HELD = /stopped_by_person|turned_off/;
const wentThrough = (event: TalkEvent) => event.kind === 'tool' && event.rawOutput !== undefined && !WAS_HELD.test(JSON.stringify(event.rawOutput));

const messagesIn = (events: readonly TalkEvent[]) => events.reduce((count, event) => count + (event.kind === 'user' ? 1 : 0), 0);

function lastTurnUsedHand(events: readonly TalkEvent[]): boolean {
  const lastAsked = events.findLastIndex(({ kind }) => kind === 'user');
  return events.slice(lastAsked + 1).some((event) => event.kind === 'tool' && isHandTool(event.title));
}

function turnsOf(events: readonly TalkEvent[], beganAt: ReadonlyMap<string, number>): TurnOfRecords[] {
  const turns: (TurnOfRecords & { answers: unknown[]; usedHand: boolean })[] = [];
  for (const event of events) {
    if (event.kind === 'user') turns.push({ id: event.id, beganAtMs: beganAt.get(event.id) ?? null, answers: [], usedHand: false });
    else if (event.kind === 'tool') {
      const turn = turns.at(-1);
      if (!turn) continue;
      if (!isHandTool(event.title)) continue;
      turn.usedHand = true;
      // Another tool may answer with any words, a file's too.
      if (event.rawOutput !== undefined) turn.answers.push(event.rawOutput);
    }
  }
  return turns;
}

/**
 * The hand's calls in the turns that show its steps or its record. One that failed keeps its row, since neither
 * tells of it; only after a Stop the record does, and an agent opened again calls failed what had gone out.
 */
function callsToldIn(events: readonly TalkEvent[], records: ReadonlyMap<string, readonly HandRecord[]>, turnWithSteps: string | null): ReadonlySet<string> {
  const told = new Set<string>();
  let [isHere, wasStopped] = [false, false];
  for (const event of events) {
    if (event.kind === 'user') {
      const own = records.get(event.id);
      isHere = own !== undefined || event.id === turnWithSteps;
      wasStopped = own?.some(({ ending }) => ending.kind === 'stopped') === true;
    } else if (isHere && event.kind === 'tool' && (wasStopped || event.status !== 'failed') && isHandTool(event.title)) told.add(event.id);
  }
  return told.size === 0 ? NO_CALLS : told;
}

/** What the hand asks, does and did in the conversation on screen, and the lines Atlas sends its agent after the person's answer. */
export function useMacHandTalk({ canHave, hand, sessionId, events, busy, status, isHeld, lastUserEventId, send, onWordsBack }: MacHandTalkOptions) {
  const t = useTranslations('macHandTalk');
  const inSentence = useAppInSentence();
  const state = useHandState();
  const has = canHave && state?.isOffered === true;
  const here = has && sessionId !== null ? state : null;
  const ask: HandAsk | null = here?.asks.find(({ conversation }) => conversation === sessionId) ?? null;
  const isTurnedOff = here !== null && !here.switch.isOn;
  const works = here?.atWork.filter(({ conversation }) => conversation === sessionId) ?? [];
  const open = works.filter(({ isTurnOpen }) => isTurnOpen);
  const lastWork: HandAtWork | null = open.toSorted((one, other) => compareText(one.lastActAt, other.lastActAt)).at(-1) ?? null;
  const work = isTurnedOff ? null : lastWork;
  /** The apps of this turn it has acted in, the first one first. */
  const steps = open.filter((own) => own.steps.length > 0).toSorted((one, other) => compareText(one.beganAt, other.beganAt));

  const [beganAt, setBeganAt] = useState<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    if (!has || !busy || lastUserEventId === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock is read once, as the turn begins
    setBeganAt((known) => (known.has(lastUserEventId) ? known : new Map(known).set(lastUserEventId, Date.now())));
  }, [busy, has, lastUserEventId]);
  const allRecords = here?.records;
  const records = useMemo(() => {
    const own = allRecords?.filter(({ conversation }) => conversation === sessionId) ?? [];
    return own.length === 0 ? NO_RECORDS : recordsByTurn(turnsOf(events, beganAt), own);
  }, [allRecords, beganAt, events, sessionId]);
  const turnWithSteps = steps.length > 0 ? lastUserEventId : null;
  const toldCalls = useMemo(
    () => (turnWithSteps === null && records.size === 0 ? NO_CALLS : callsToldIn(events, records, turnWithSteps)),
    [events, records, turnWithSteps],
  );
  const lastRecordOf = (app: string) => allRecords?.findLast((record) => record.conversation === sessionId && record.app.id === app)?.id;
  /** The work of a record that still waits though its turn is over: only the newest record of its app can go on. */
  const waitingOf = (record: HandRecord): HandAtWork | null =>
    works.find(({ app, isTurnOpen, waits }) => !isTurnOpen && (waits === 'front' || waits === 'permission' || waits === 'app-permission') && app.id === record.app.id && lastRecordOf(app.id) === record.id) ?? null;

  const [line, setLine] = useState<OwnLine | null>(null);
  const settledLine = useRef<OwnLine | null>(null);
  const messages = messagesIn(events);
  const [offs, setOffs] = useState({ isOff: isTurnedOff, count: 0 });
  if (offs.isOff !== isTurnedOff) setOffs({ isOff: isTurnedOff, count: offs.count + (isTurnedOff ? 1 : 0) });
  const [stoppedTurn, setStoppedTurn] = useState<string | null>(null);
  const isTurnStopped = stoppedTurn !== null && stoppedTurn === lastUserEventId;
  useEffect(() => {
    if (line === null || settledLine.current === line || isHeld) return;
    // Whatever the person did since is their last word: a message, a Stop anywhere, or turning the hand off.
    if (messages > line.after || sessionId !== line.of || offs.count > line.offs || isTurnStopped) {
      settledLine.current = line;
      return;
    }
    if (status !== 'ready') return;
    settledLine.current = line;
    if (howLastTurnEnded(sessionId, events) === 'stopped') return;
    if (handCallsIn(events).some((call) => !line.calls.has(call.id) && wentThrough(call))) return;
    void send(line.text, undefined, 'app').then((went) => {
      if (!went) onWordsBack(line.text);
    });
  }, [events, isHeld, isTurnStopped, line, messages, offs, onWordsBack, send, sessionId, status]);
  const says = (text: string) => setLine({ text, after: messages, of: sessionId, offs: offs.count, calls: new Set(handCallsIn(events).map(({ id }) => id)) });
  const onAnswered = (asked: HandAsk, answer: HandAnswer, sends: boolean) => {
    const said = inSentence(asked.app);
    if (sends && answer !== 'refuse') says(t('sent.allowed', { app: said.app, josa: said.object }));
  };
  const onGoOn = (sends: boolean) => {
    if (sends) says(t('sent.goOn'));
  };

  const [isStopping, setIsStopping] = useState(false);
  const stoppingRef = useRef(false);
  const conversation = work?.conversation ?? null;
  /** The hand first, so no further act starts while the agent is still being told; then the turn, whatever the hand said. */
  const stopFirst = useCallback((stopTurn: () => void) => {
    setStoppedTurn(lastUserEventId);
    if (conversation === null) return stopTurn();
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setIsStopping(true);
    void Promise.race([stopHand(conversation), sleep(HAND_STOPS_WITHIN_MS)]).finally(() => {
      stoppingRef.current = false;
      setIsStopping(false);
      stopTurn();
    });
  }, [conversation, lastUserEventId]);

  return {
    has,
    hand,
    ask,
    // The card stands in its place while it asks.
    work: ask === null ? work : null,
    /** The agent wanted an app in its last turn, and the person has turned the hand off. Any other chat is left alone. */
    isOffInTheWay: isTurnedOff && lastTurnUsedHand(events),
    isListAddedTo: here?.isListAddedTo === true,
    /** The work waits for the person: for macOS's permission, or until they leave the app. */
    isHeld: work !== null && work.waits !== 'nothing',
    steps,
    records,
    toldCalls,
    waitingOf,
    onAnswered,
    onGoOn,
    isStopping,
    isTurnStopped,
    stopFirst,
  };
}
