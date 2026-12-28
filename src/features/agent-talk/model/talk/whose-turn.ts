import type { OpenAsk, TalkChange, TalkLine, TalkTurn, TalkView } from '@/shared/contract/task-asks';

import { turnBecame, type TurnBecame } from './standing-of-talk';

/** A message that went out from here. `row`: the one that shows it already. */
export interface Sent {
  id: string;
  text: string;
  row: string | null;
  /** It shows in the terminal: a command that was `entered`, or a line `typed` there that waits for the person's Enter. */
  isInTerminal?: 'entered' | 'typed';
}

/** A message the talk has a line of, whoever wrote it. */
export interface Said {
  line: string;
  text: string;
  sent: Sent | null;
}
export const rowOfSaid = ({ line, sent }: Said): string => sent?.row ?? line;

/** The turn the page has begun. */
interface HeldTurn {
  /** As the talk names it. `null` until the talk says that it is this one. */
  turn: string | null;
  /** The last turn there was before it. */
  since: string | null;
  /** `null` for one that no message from here began. */
  sent: Sent | null;
}

/** What was said, and to which turn it belongs, as far as the talk has told. */
export interface TurnBook {
  unheard: readonly Sent[];
  heard: ReadonlyMap<string, Said>;
  held: HeldTurn | null;
}
export const NO_TURNS: TurnBook = { unheard: [], heard: new Map(), held: null };

/**
 * What the page is to do: begin a turn, end the one it has begun, or nothing. `said: null`: nobody's message
 * began it.
 */
export type TurnStep =
  | { is: 'nothing' }
  | { is: 'begins'; said: Said | null }
  | { is: 'over'; became: Exclude<TurnBecame, { kind: 'goes-on' }> };

/** These say nothing of whose turn it is, and some come with every word. */
const TELLS_NO_TURN: ReadonlySet<TalkChange['kind']> = new Set(['grew', 'step-became', 'step-judged', 'let-go', 'ask-over', 'has-unheard-past', 'runs-with', 'sending', 'sending-became', 'stopping']);

const squeezed = (text: string): string => text.replace(/\s+/g, '');
const openTurnOf = ({ turns, stands }: TalkView): TalkTurn | null => {
  const last = turns.at(-1);
  return last && last.ended === null && stands !== 'ended' ? last : null;
};
const turnsAfter = ({ turns }: TalkView, since: string | null): readonly TalkTurn[] => turns.slice(turns.findIndex(({ id }) => id === since) + 1);

export const withSent = (book: TurnBook, sent: Sent): TurnBook => ({ ...book, unheard: [...book.unheard, sent] });
export const withoutSent = (book: TurnBook, id: string): TurnBook => ({ ...book, unheard: book.unheard.filter((sent) => sent.id !== id) });
/** `sent` begins the next turn, which comes after `since`. */
export const heldFor = (book: TurnBook, sent: Sent, since: string | null): TurnBook => ({ ...book, held: { turn: null, since, sent } });
export const released = (book: TurnBook): TurnBook => (book.held === null ? book : { ...book, held: null });
/** The lines that were heard are known also in the terminal that goes on. */
export const inNoTerminal = (book: TurnBook): TurnBook => ({ ...NO_TURNS, heard: book.heard });

function withHeard(book: TurnBook, view: TalkView, change: TalkChange | null): TurnBook {
  const fresh = view.lines.filter((line) => line.body.kind === 'person' && !book.heard.has(line.id));
  if (fresh.length === 0) return book;
  const heard = new Map(book.heard);
  let { unheard } = book;
  const canBe = new Set(turnsAfter(view, book.held?.since ?? null).map(({ id }) => id));
  for (const { id, turn, body } of fresh) {
    if (body.kind !== 'person') continue;
    const isAfter = turn === null || canBe.has(turn);
    const sameText = isAfter ? unheard.find(({ text }) => squeezed(text) === squeezed(body.text)) : undefined;
    // Atlas typed it, so it is one of these though its words came otherwise.
    const sent = sameText ?? (isAfter && body.written !== 'elsewhere' && (change !== null || turn !== null) ? unheard.at(-1) : undefined) ?? null;
    if (sent) unheard = unheard.filter((one) => one !== sent);
    heard.set(id, { line: id, text: body.text, sent });
  }
  return { ...book, unheard, heard };
}

const lineOfSent = ({ heard }: TurnBook, sent: Sent): string | null => [...heard.values()].find((said) => said.sent?.id === sent.id)?.line ?? null;
const firstSaidIn = ({ heard }: TurnBook, { lines }: TalkView, turn: string): Said | null => heard.get(lines.find((line) => line.turn === turn && heard.has(line.id))?.id ?? '') ?? null;

/** The turn that is begun, by the line of the message that began it. */
function turnOfHeld(book: TurnBook, held: HeldTurn, { lines }: TalkView): { turn: string | null; waits: boolean } {
  if (held.sent === null || held.turn !== null) return { turn: held.turn, waits: false };
  const own = lineOfSent(book, held.sent);
  const line = own === null ? undefined : lines.find(({ id }) => id === own);
  return { turn: line?.turn ?? null, waits: line !== undefined && line.turn === null };
}

/** How the turn that is begun stands. */
export function heldBecame(book: TurnBook, view: TalkView): TurnBecame {
  const { held } = book;
  if (held === null) return { kind: 'goes-on' };
  const { turn, waits } = turnOfHeld(book, held, view);
  if (turn !== null) return turnBecame(view, view.turns.find(({ id }) => id === turn) ?? 'not-held');
  // Another turn runs while the message waits, and its end is not the end of this one.
  return turnBecame(view, waits ? null : turnsAfter(view, held.since)[0] ?? null);
}

/**
 * Whether the message a terminal was opened with stayed out of it. One with a limit does where nothing is heard,
 * as nobody could hold the agent to it.
 */
export function openingNotEntered({ held, unheard }: TurnBook, { hears, sending }: TalkView, isLimited: boolean): { kind: 'not-entered' } | null {
  if (held?.turn !== null) return null;
  if (isLimited && hears === 'nothing') return { kind: 'not-entered' };
  const isIt = sending?.state.kind === 'not-entered' && !unheard.some(({ id }) => id === sending.id && id !== held.sent?.id);
  return isIt ? { kind: 'not-entered' } : null;
}

/**
 * Whether the message of the turn that is begun was a command, whose menu or result shows in the terminal. One that
 * begins a turn after all is heard of as if it was typed there. `isFirst`: its terminal was opened with it, and names it.
 */
export function commandEntered({ held }: TurnBook, { sending }: TalkView, isFirst: boolean): { kind: 'over'; stopReason: 'command' } | null {
  if (held === null || held.turn !== null || sending?.state.kind !== 'command-entered') return null;
  return isFirst || sending.id === held.sent?.id ? { kind: 'over', stopReason: 'command' } : null;
}

/** Takes in what the talk tells. `isBusy`: the page has begun a turn whose message it has not sent yet. */
export function heardInTalk(before: TurnBook, view: TalkView, change: TalkChange | null, isBusy: boolean): { book: TurnBook; step: TurnStep } {
  if (change !== null && TELLS_NO_TURN.has(change.kind)) return { book: before, step: { is: 'nothing' } };
  const book = withHeard(before, view, change);
  const open = openTurnOf(view);
  if (book.held === null) {
    if (isBusy || open === null) return { book, step: { is: 'nothing' } };
    const said = firstSaidIn(book, view, open.id);
    const hasBegun = said !== null || change?.kind === 'asked' || (change === null && view.asks.length > 0) || view.lines.some(({ turn }) => turn === open.id);
    if (!hasBegun) return { book, step: { is: 'nothing' } };
    return { book: { ...book, held: { turn: open.id, since: view.turns.at(-2)?.id ?? null, sent: null } }, step: { is: 'begins', said } };
  }
  const became = heldBecame(book, view);
  if (became.kind !== 'goes-on') return { book, step: { is: 'over', became } };
  const { turn } = turnOfHeld(book, book.held, view);
  return { book: { ...book, held: { ...book.held, turn } }, step: { is: 'nothing' } };
}

/** Whether `ask` is surely of the turn that is begun, so that its card may name the request of that turn. */
export function isOfHeldTurn({ held }: TurnBook, view: TalkView, ask: Pick<OpenAsk, 'step' | 'helper'>): boolean {
  const open = openTurnOf(view);
  if (held === null || held.turn === null || open?.id !== held.turn) return false;
  const step = view.lines.findLast(({ id }) => id === ask.step);
  // A helper goes on after the turn that began it.
  return step ? step.turn === held.turn : ask.helper === null;
}

const waitsIn = (line: TalkLine): boolean => line.body.kind === 'person' && line.turn === null;

const waitingLines = ({ heard }: TurnBook, view: TalkView): { id: string; text: string }[] =>
  view.lines.filter(waitsIn).flatMap(({ id }) => heard.get(id) ?? []).flatMap(({ line, text, sent }) => (sent?.row ? [] : { id: sent?.id ?? line, text }));

/** The messages that no turn has taken up yet, first first, and have no row. */
export function waitingIn(book: TurnBook, view: TalkView): { id: string; text: string }[] {
  return [
    ...waitingLines(book, view),
    ...book.unheard.flatMap(({ id, text, row, isInTerminal }) => (row !== null || isInTerminal ? [] : { id, text })),
  ];
}

/** What nobody sends any more once the terminal ends, first first. Lines of one that ended by itself are drawn as rows. */
export function unsentAtTheEnd(book: TurnBook, view: TalkView | null): string[] {
  const lines = view === null || view.stands === 'ended' ? [] : waitingLines(book, view);
  return [...lines, ...book.unheard.filter(({ row, isInTerminal }) => row === null && isInTerminal !== 'entered')].map(({ text }) => text);
}
