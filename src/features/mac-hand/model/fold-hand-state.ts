import type { HandAtWork, HandStateItem, HandStateSnapshot, HandStep } from '../contract';

export type HandState = HandStateSnapshot;

/** The row with the same name gives up its place; a new one comes last. */
function placed<Row>(rows: readonly Row[], row: Row, isSame: (other: Row) => boolean): Row[] {
  const at = rows.findIndex(isSame);
  return at < 0 ? [...rows, row] : rows.with(at, row);
}

const isWorkOf = (conversation: string, app: string) => (work: HandAtWork) => work.conversation === conversation && work.app.id === app;

/** The step an agent did last before the person turned the hand off, and its app; `null` where nothing had been done. */
export function lastStepBeforeOff({ switch: { stopped }, atWork, records }: HandState): { app: HandAtWork['app']; step: HandStep } | null {
  if (stopped === null) return null;
  const isOfIt = (work: Pick<HandAtWork, 'conversation' | 'app'>) => work.conversation === stopped.conversation && work.app.id === stopped.app.id;
  const step = (atWork.find(isOfIt) ?? records.findLast(isOfIt))?.steps.at(-1);
  return step ? { app: stopped.app, step } : null;
}

/** The present after one item, as the owner of the stream folds it. */
export function foldHandState(state: HandState, item: HandStateItem): HandState {
  switch (item.kind) {
    case 'switched':
      return { ...state, switch: item.switch };
    case 'control-set':
      return { ...state, control: item.control };
    case 'macos-says':
      return { ...state, permission: item.permission };
    case 'every-app-set':
      return { ...state, isEveryAppAllowed: item.isAllowed };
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
