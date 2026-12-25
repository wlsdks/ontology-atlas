import type { CallOutput, CallRow, CallState, EndedEarly, MovedInto, RefusedBecause, Remark, Row, RowId, Subject } from '@/shared/contract/conversations';

import type { AcpEvent, AcpRefusalReason } from '../conversation/acp-events';

type Notice = Extract<AcpEvent, { kind: 'notice' }>;

/** A call in one of these may still do something. */
export const STILL_OPEN: ReadonlySet<string> = new Set(['pending', 'in_progress']);

export interface RowsReader {
  /** The rows of one conversation as the transcript draws them. A row that did not change keeps its object. */
  read: (rows: readonly Row[]) => AcpEvent[];
  /** Draws a row not read yet under a name the page gave it before the app told of it. */
  name: (row: RowId, id: string) => void;
  nameOf: (row: RowId) => string;
}

/** `serverGate`: the Atlas server asks before a vault write whatever mode the program is in. */
export function createRowsReader(conversation: string, serverGate: () => boolean): RowsReader {
  const made = new WeakMap<Row, AcpEvent>();
  const names = new Map<RowId, string>();
  const nameOf = (row: RowId) => names.get(row) ?? `${conversation}/${row}`;
  const eventOf = (row: Row) => {
    const known = made.get(row);
    if (known !== undefined) return known;
    const event = shownRow(row, nameOf(row.id), serverGate());
    made.set(row, event);
    return event;
  };
  return { read: (rows) => rows.map(eventOf), name: (row, id) => void names.set(row, id), nameOf };
}

function shownRow({ body }: Row, id: string, serverGate: boolean): AcpEvent {
  switch (body.kind) {
    case 'person': {
      const { text, shown, author } = body.request;
      return { kind: 'user', id, text, ...(shown === null ? {} : { shown }), ...(author === 'person' ? { fromPerson: true } : {}) };
    }
    case 'agent':
    case 'thought': return { kind: body.kind, id, text: body.text };
    case 'call': return shownCall(body.call, id);
    case 'remark': return { kind: 'notice', id, ...shownRemark(body.remark, serverGate) };
  }
}

function shownCall(call: CallRow, id: string): AcpEvent {
  return {
    kind: 'tool',
    id: call.call ?? id,
    title: call.title,
    toolKind: call.kind,
    status: statusOf(call.state),
    ...(call.state.kind === 'refused' ? { refused: true as const } : {}),
    ...(call.input === null ? {} : { rawInput: call.input }),
    ...(call.files.length > 0 ? { locations: call.files } : {}),
    ...(call.output === null ? {} : { rawOutput: shownOutput(call.output) }),
    ...(call.told === 'in-history' ? { replayed: true } : {}),
  };
}

/** In the protocol's own words, which the transcript reads. */
function statusOf(state: CallState): string {
  if (state.kind === 'other') return state.word;
  if (state.kind === 'refused') return 'failed';
  return state.kind === 'in-progress' ? 'in_progress' : state.kind;
}

function shownOutput(output: CallOutput): unknown {
  if (output.kind === 'whole') return output.output;
  const { letters, hash, found } = output;
  return { preview: 'tool-output', chars: letters, hash, ...(found === null ? {} : { [found.kind]: found.count }) };
}

const ENDED_EARLY: Record<EndedEarly, string> = {
  stopped: 'turn-stopped',
  'stopped-before-answer': 'turn-stopped-before-answer',
  failed: 'turn-failed',
  'on-refusal': 'turn-ended-on-refusal',
};

const MODE_MOVED: Record<MovedInto, string> = {
  asking: 'mode-moved-asking',
  unchecked: 'mode-moved-unchecked',
  'never-asking': 'mode-moved',
  profile: 'profile-mode-moved',
};

function shownRemark(remark: Remark, serverGate: boolean): Omit<Notice, 'kind' | 'id'> {
  switch (remark.kind) {
    case 'allowed-by-rule': return { text: 'auto-allowed', ...named(remark.subject) };
    case 'applied-unasked': return { text: 'applied-without-review', ...named(remark.subject) };
    case 'refused-by-rule': {
      const because = reasonOf(remark.refusal.because);
      return { text: 'auto-refused', ...named(remark.refusal.subject), ...(because === null ? {} : { because }) };
    }
    case 'question-withdrawn': return { text: 'question-withdrawn', ...named(remark.subject) };
    case 'stopped-after-allow': return { text: 'stopped-after-allow', ...named(remark.subject), may: remark.may === 'writes' ? 'written' : 'run' };
    case 'unstated-change': return { text: 'unstated-change' };
    case 'ended-early': return { text: ENDED_EARLY[remark.how] };
    case 'history-cut-short': return { text: 'replay-cut-short' };
    case 'not-reopened': return { text: 'not-reopened' };
    case 'allow-taken-back': return { text: 'allow-taken-back' };
    case 'mode-moved': return { text: MODE_MOVED[remark.into], mode: remark.to, ...left(remark.from), serverGate };
    case 'mode-setting-back': return { text: 'mode-setting-back', mode: remark.to, ...left(remark.from) };
    case 'mode-set-back': return { text: 'mode-set-back', mode: remark.to, ...left(remark.from) };
    case 'mode-not-set-back': return { text: 'mode-not-set-back', ...left(remark.from) };
    case 'mode-stopped': return { text: 'mode-stopped', ...left(remark.from) };
    case 'commands-ask': return { text: 'fix-commands-ask' };
    case 'holder':
      switch (remark.says.kind) {
        case 'gate-off': return { text: 'gate-off' };
        case 'commands-ask': return { text: 'fix-commands-ask' };
        case 'undo-not-ready': return { text: 'undo-not-ready' };
        case 'undo-unavailable': return { text: 'undo-unavailable', detail: remark.says.reason };
      }
  }
}

const left = (from: string | null) => (from === null ? {} : { from });

const named = ({ target, concept }: Subject) => ({ detail: target, ...(concept === null ? {} : { concept }) });

function reasonOf(because: RefusedBecause | null): AcpRefusalReason | null {
  if (because === null) return null;
  // The judge of organization documents wrote them, in the shape `inspectOrganization` tells them too.
  if (because.kind === 'problems') return { problems: because.problems as Extract<AcpRefusalReason, { problems: unknown }>['problems'] };
  return because.folder === 'organization' || because.folder === 'deliverables' ? { only: because.folder } : null;
}
