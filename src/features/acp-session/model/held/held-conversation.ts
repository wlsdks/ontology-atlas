import type { CallPatch, CallRow, Change, ConversationItem, ConversationShown, RememberedShown, Row, RowChange, View } from '@/shared/contract/conversations';

/** Lines a program said beside the protocol, as many as Rust keeps. */
const KEPT_BESIDE = 20;
const KEPT_REMEMBERED = 200;

/**
 * Takes what changed into `present`, in place, exactly as Rust's `fold` of the stream does
 * (`held-conversation.test.ts` folds what Rust folded). A row that changed is a new object and every
 * other one stays the same, so what was made of a row can be kept by it.
 */
export function take(present: ConversationShown, item: ConversationItem): void {
  switch (item.kind) {
    case 'changed': return takeChange(present.view, item.change);
    case 'program':
      present.program = item.program;
      present.notStarted = null;
      present.notWritten = null;
      present.notice = null;
      present.beside = [];
      return;
    case 'not-started': present.notStarted = item.why; return;
    case 'not-written': present.notWritten = item.why; return;
    case 'notice': present.notice = item.notice; return;
    case 'beside': present.beside = [...present.beside, item.line].slice(-KEPT_BESIDE); return;
    case 'remembered':
      present.remembered = [...present.remembered.filter((kept) => !isReplacedBy(kept, item.remembered)), item.remembered].slice(-KEPT_REMEMBERED);
      return;
    case 'model-kept': present.keptModel = item.model; return;
  }
}

function isReplacedBy(kept: RememberedShown, later: RememberedShown): boolean {
  if (kept.session !== later.session) return false;
  if (kept.kind === 'seen-mode' || later.kind === 'seen-mode') return kept.kind === later.kind;
  return kept.text === later.text && kept.repeat === later.repeat && kept.how === later.how;
}

export function takeChange(view: View, change: Change): void {
  switch (change.kind) {
    case 'session': view.session = change.session; return;
    case 'phase': view.phase = change.phase; return;
    case 'last-turn': view.lastTurn = change.outcome; return;
    case 'row': return takeRow(view.rows, change.change);
    case 'large-answer':
    case 'applied-unasked': return;
    case 'card-opened': view.cards = [...view.cards, change.card]; return;
    case 'card-closed': view.cards = view.cards.filter((card) => card.id !== change.card); return;
    case 'plan': view.plan = change.plan; return;
    case 'commands': view.commands = change.commands; return;
    case 'offers': view.offers = change.offers; return;
    case 'model': view.model = change.model; return;
    case 'mode': view.mode = change.mode; return;
    case 'usage': view.usage = change.usage; return;
    case 'waits-for': view.waitsFor = change.waitsFor; return;
    case 'past': view.past = change.past; return;
  }
}

function takeRow(rows: Row[], change: RowChange): void {
  if (change.kind === 'told') return void rows.unshift(...change.rows);
  if (change.kind === 'added') return void rows.push(change.row);
  // What changes is nearly always among the last rows.
  const at = rows.findLastIndex((row) => row.id === change.row);
  const row = rows[at];
  if (row === undefined) return;
  if (change.kind === 'removed') rows.splice(at, 1);
  else rows[at] = { ...row, body: changed(row.body, change) };
}

function changed(body: Row['body'], change: Exclude<RowChange, { kind: 'told' | 'added' | 'removed' }>): Row['body'] {
  if (change.kind === 'joined') {
    if (body.kind === 'agent' || body.kind === 'thought') return { ...body, text: body.text + change.text };
    return body.kind === 'person' ? { ...body, request: { ...body.request, text: body.request.text + change.text } } : body;
  }
  if (change.kind === 'call') return body.kind === 'call' ? { ...body, call: patched(body.call, change.patch) } : body;
  return body.kind === 'remark' ? { ...body, remark: change.remark } : body;
}

function patched(call: CallRow, patch: CallPatch): CallRow {
  return {
    ...call,
    title: patch.title ?? call.title,
    kind: patch.kind ?? call.kind,
    state: patch.state ?? call.state,
    input: patch.input ?? call.input,
    files: patch.files ?? call.files,
    output: patch.output ?? call.output,
  };
}
