import type { HandAtWork, HandStateItem, HandStateSnapshot } from '../contract';

/** Why the hand cannot be used at all, though this build has it. */
export type HandTrouble = 'picks-of-a-newer-atlas' | 'picks-not-readable' | 'atlas-not-signed';

/** The contract does not tell the trouble yet: with it there, this type and `Told` are the generated ones. */
export type HandState = HandStateSnapshot & { trouble?: HandTrouble | null };
type Told = HandStateItem | { kind: 'troubled'; trouble: HandTrouble | null };

/** The row with the same name gives up its place; a new one comes last. */
function placed<Row>(rows: readonly Row[], row: Row, isSame: (other: Row) => boolean): Row[] {
  const at = rows.findIndex(isSame);
  return at < 0 ? [...rows, row] : rows.with(at, row);
}

const isWorkOf = (conversation: string, app: string) => (work: HandAtWork) => work.conversation === conversation && work.app.id === app;

/** The present after one item, as the owner of the stream folds it. */
export function foldHandState(state: HandState, item: Told): HandState {
  switch (item.kind) {
    case 'picked':
      return { ...state, picks: placed(state.picks, item.row, ({ id }) => id === item.row.id) };
    case 'unpicked':
      return { ...state, picks: state.picks.filter(({ id }) => id !== item.app) };
    case 'asks':
      return { ...state, asks: placed(state.asks, item.ask, ({ id }) => id === item.ask.id) };
    case 'answered':
      return { ...state, asks: state.asks.filter(({ id }) => id !== item.ask) };
    case 'works':
      return { ...state, atWork: placed(state.atWork, item.atWork, isWorkOf(item.atWork.conversation, item.atWork.app.id)) };
    case 'left': {
      const isLeft = isWorkOf(item.conversation, item.app);
      return { ...state, atWork: state.atWork.filter((work) => !isLeft(work)) };
    }
    case 'recorded':
      return { ...state, records: placed(state.records, item.record, ({ id }) => id === item.record.id) };
    case 'forgotten':
      return { ...state, records: state.records.filter(({ id }) => id !== item.record) };
    case 'troubled':
      return { ...state, trouble: item.trouble };
    default:
      return state;
  }
}
