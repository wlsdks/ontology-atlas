import type { EarlierLines, LineBody, TalkChange, TalkLine, TalkTurn, TalkView } from '@/shared/contract/task-asks';

/** From the newest, as nearly every change is of one of the last lines. */
const placeOf = (lines: readonly TalkLine[], id: string): number => lines.findLastIndex((line) => line.id === id);

/** The lines with another body for the line `id`; every other line stays the same object, so its row draws nothing again. */
function withBody(view: TalkView, id: string, change: (body: LineBody) => LineBody): TalkView {
  const place = placeOf(view.lines, id);
  const line = view.lines[place];
  return line ? { ...view, lines: view.lines.with(place, { ...line, body: change(line.body) }) } : view;
}

const startOf = ({ startedAt }: TalkTurn): string => startedAt ?? '';

function withTurn(turns: readonly TalkTurn[], turn: TalkTurn): TalkTurn[] {
  const place = turns.findLastIndex(({ id }) => id === turn.id);
  if (place >= 0) return turns.with(place, turn);
  return turns.toSpliced(turns.findLastIndex((each) => startOf(each) <= startOf(turn)) + 1, 0, turn);
}

/** The conversation after one change, as Rust's own fold takes it. */
export function taken(view: TalkView, change: TalkChange): TalkView {
  switch (change.kind) {
    case 'added': {
      const place = change.before === null ? view.lines.length : placeOf(view.lines, change.before);
      return place < 0 ? { ...view, earlier: view.earlier + 1 } : { ...view, lines: view.lines.toSpliced(place, 0, change.line) };
    }
    case 'grew':
      return withBody(view, change.id, (body) => (body.kind === 'words' ? { ...body, text: body.text + change.text } : body));
    case 'became': {
      const place = placeOf(view.lines, change.line.id);
      return place < 0 ? view : { ...view, lines: view.lines.with(place, change.line) };
    }
    case 'step-became': {
      const { state, startedAt, endedAt, returned } = change;
      return withBody(view, change.id, (body) => (body.kind === 'step' ? { ...body, state, startedAt, endedAt, returned } : body));
    }
    case 'step-judged': {
      const { heldBack, notes } = change;
      return withBody(view, change.id, (body) => (body.kind === 'step' ? { ...body, heldBack, notes } : body));
    }
    case 'let-go': {
      const here = Math.max(0, change.many - view.earlier);
      return { ...view, letGo: view.letGo + change.many, earlier: Math.max(0, view.earlier - change.many), lines: here > 0 ? view.lines.slice(here) : view.lines };
    }
    case 'turned': return { ...view, turns: withTurn(view.turns, change.turn) };
    case 'asked': return { ...view, asks: [...view.asks, change.ask] };
    case 'ask-over': return { ...view, asks: view.asks.filter(({ id }) => id !== change.id) };
    case 'stands': return { ...view, stands: change.stands };
    case 'heard': return { ...view, hears: change.hears, lastHeardAt: change.lastHeardAt };
    case 'asks-first': return { ...view, asksFirst: change.asks };
    case 'has-unheard-past': return { ...view, hasUnheardPast: true };
    case 'runs-with': return { ...view, runsWith: change.runsWith };
    case 'not-begun': return { ...view, notBegun: change.why };
    case 'sending': return { ...view, sending: change.message };
    case 'sending-became': {
      if (view.sending === null) return view;
      const text = change.state.kind === 'sent' ? '' : view.sending.text;
      return { ...view, sending: { ...view.sending, text, state: change.state } };
    }
    case 'stopping': return { ...view, stopping: change.stopping };
  }
}

/** Whether a change is of the lines before those of `view`, so an answer about them that is under way may be old. */
export function isOfEarlier(view: TalkView, change: TalkChange): boolean {
  switch (change.kind) {
    case 'added': return change.before !== null && placeOf(view.lines, change.before) < 0;
    case 'grew': case 'step-became': case 'step-judged': return placeOf(view.lines, change.id) < 0;
    case 'became': return placeOf(view.lines, change.line.id) < 0;
    case 'let-go': return true;
    default: return false;
  }
}

/** The conversation with the lines that stand before its first. */
export function withEarlier(view: TalkView, before: EarlierLines): TalkView {
  const known = new Set(view.turns.map(({ id }) => id));
  return { ...view, earlier: before.earlier, lines: [...before.lines, ...view.lines], turns: [...before.turns.filter(({ id }) => !known.has(id)), ...view.turns] };
}

/** Whether the person said something since `before`, at the end of what it held and not in an earlier part that came. */
export function hasSaidMore(before: Pick<TalkView, 'lines'>, { lines }: Pick<TalkView, 'lines'>): boolean {
  const isPersons = ({ body }: TalkLine) => body.kind === 'person';
  const last = lines.findLastIndex(isPersons);
  if (last < 0 || lines[last]!.id === before.lines.findLast(isPersons)?.id) return false;
  return last > lines.findIndex(({ id }) => id === before.lines[0]?.id);
}
