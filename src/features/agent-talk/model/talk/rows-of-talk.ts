import type { KeptDetail, StandInModel, Step, StepState, TalkLine } from '@/shared/contract/task-asks';
import { readRequestLine } from '@/shared/lib/agent-request/request-line';

import type { TalkEvent } from '../conversation/talk-events';
import { atlasToolMode } from '../permissions/atlas-tool-policy';
import { isHandTool } from '../tool-calls/tool-label';
import { toolRowOf, type ToolRow } from '../session-updates/tool-row';
import { VAULT_MCP_SERVER_NAME } from '../runtime-wiring/vault-mcp-server';
import { askedToolOf } from './ask-of-talk';
import { kindOfStep, pageToolName, wholePath } from './talk-tools';

const STATUS_BY_STATE: Readonly<Record<StepState, string>> = {
  runs: 'in_progress', done: 'completed', failed: 'failed', refused: 'failed', stopped: 'cancelled',
  // Its end was not heard, so the row says neither that it was done nor that it failed.
  'not-told': 'unknown',
};

/** The tool with which Claude Code keeps its list of what is to be done; it is drawn as the plan, not as a row. */
export const isPlanStep = ({ tool }: { tool: string }): boolean => tool === 'TodoWrite';

const TITLE_BY_KIND: Readonly<Record<string, string>> = { read: 'Read', edit: 'Edit' };

/** Whether the row reads what the tool was given and gave back, which a line leaves out. */
export function readsDetail(step: Step): boolean {
  // The answer of the hand names its record, and what was searched for stands only in what the search was given.
  return isPlanStep(step) || step.does === 'search' || isHandTool(step.tool) || atlasToolMode(pageToolName(step.tool, step.isAtlas), VAULT_MCP_SERVER_NAME) !== null;
}

function inputOf(step: Step, folder: string, detail: KeptDetail | null): Record<string, unknown> {
  const { given } = detail ?? {};
  if (given && given.kind !== 'choice') return askedToolOf(given, folder).input;
  const [file] = step.files;
  return { ...(step.command === null ? {} : { command: step.command }), ...(step.description === null ? {} : { description: step.description }), ...(file === undefined ? {} : { file_path: wholePath(file, folder) }) };
}

/** One step as its row. `detail` where it was read. */
export function stepRowOf(id: string, step: Step, state: StepState, { folder, detail = null, evidence = false }: { folder: string; detail?: KeptDetail | null; evidence?: boolean }): ToolRow {
  const tool = pageToolName(step.tool, step.isAtlas);
  const kind = kindOfStep(step.tool, step.does);
  const [file] = step.files;
  const title = tool.startsWith('mcp__') ? tool
    // The panel tells a page that was written whole from one that was changed by this word.
    : tool === 'Write' && file !== undefined ? `Write ${file}`
    : step.command ?? (file !== undefined ? TITLE_BY_KIND[kind] ?? tool : kind === 'think' ? step.description ?? tool : tool);
  return toolRowOf({
    toolCallId: id,
    title,
    ...(tool.startsWith('mcp__') ? { name: tool } : {}),
    kind,
    status: STATUS_BY_STATE[state],
    rawInput: inputOf(step, folder, detail),
    locations: step.files.map((path) => ({ path: wholePath(path, folder) })),
    ...(detail?.returned ? { rawOutput: [{ type: 'text', text: detail.returned.text }] } : {}),
    // A refused call never ran, which the row says in place of a failure.
    ...(state === 'refused' ? { _meta: { terminal_exit: { exit_code: null } } } : {}),
  }, evidence);
}

export interface RowsRead {
  folder: string;
  detail?: KeptDetail | null;
  evidence?: boolean;
}

/** The row of one line of a talk; `null` for a line that the panel draws otherwise. */
export function rowOf({ id, body }: TalkLine, read: RowsRead): TalkEvent | null {
  switch (body.kind) {
    case 'person': {
      const { text, shown } = readRequestLine(body.text);
      return { kind: 'user', id, text, ...(shown ? { shown } : { fromPerson: true as const }) };
    }
    case 'words': return body.text === '' ? null : { kind: 'agent', id, text: body.text, ...(body.shown === null ? {} : { shown: body.shown }) };
    case 'step': {
      if (isPlanStep(body.step)) return null;
      const told = stepRowOf(id, body.step, body.state, read);
      const row = body.step.changed === null ? told : { ...told, changed: body.step.changed };
      const { startedAt, endedAt } = body;
      return body.step.command === null || startedAt === null || endedAt === null ? row : { ...row, tookMs: Date.parse(endedAt) - Date.parse(startedAt) };
    }
    case 'gap': return { kind: 'notice', id, text: 'talk-gap' };
    // The question had its card, and its row says how it went.
    case 'answer': return body.answer.kind === 'chose' ? { kind: 'notice', id, text: 'talk-chose', detail: body.answer.picked.map((each) => each.join(', ')).join(' · ') } : null;
  }
}

/** Says that the oldest lines are gone, above all that are here. */
export const UNHEARD_PAST: TalkEvent = { kind: 'notice', id: 'talk-unheard-past', text: 'talk-unheard-past' };

/** This system has no sandbox for the commands of a fix, so each asks. */
export const FIX_COMMANDS_ASK: TalkEvent = { kind: 'notice', id: 'fix-commands-ask', text: 'fix-commands-ask' };
/** Says once that Claude Code tells nothing here, so nothing of it is guarded or undone. */
export const NOTHING_TOLD: TalkEvent = { kind: 'notice', id: 'talk-nothing-told', text: 'talk-nothing-told' };

/** Another model answers than the one that was picked or that the person's settings name. */
export const modelStandsIn = (id: string, { wanted, name }: StandInModel): TalkEvent => ({ kind: 'notice', id: `model-stands-in-${id}`, text: 'model-stands-in', detail: wanted, model: name });
/** Its program was started again, as it takes another limit from its start only. */
export const beganAgain = (id: string): TalkEvent => ({ kind: 'notice', id: `talk-began-again-${id}`, text: 'talk-began-again' });

/** Its line could not be written, so it is not found again after Atlas was closed. */
export const NOT_KEPT: TalkEvent = { kind: 'notice', id: 'talk-not-kept', text: 'talk-not-kept' };

const OF_ATLAS = `mcp__${VAULT_MCP_SERVER_NAME}__`;

/** What Atlas's own check says of a call, whatever became of it. */
const OF_THE_GUARD: ReadonlySet<string> = new Set(['answer-may-not-have-arrived', 'not-seen-by-the-guard']);

/** The lines under a step: why Atlas held it back, what does not fit in what it wrote, and where it was not looked at. */
export function noticesOfStep({ id, body }: TalkLine): TalkEvent[] {
  if (body.kind !== 'step') return [];
  const { step, state, heldBack, notes } = body;
  const target = step.files[0] ?? step.command ?? step.description ?? (step.isAtlas ? pageToolName(step.tool, true).slice(OF_ATLAS.length) : step.tool);
  if (heldBack !== null) {
    const isWords = heldBack.kind === 'persons-words';
    return [{ kind: 'notice', id: `held:${id}`, text: 'auto-refused', detail: isWords ? heldBack.file : target, because: isWords ? { problems: [{ code: `${heldBack.words}-changed` }] } : { heldBack: heldBack.kind } }];
  }
  const ofGuard: TalkEvent[] = notes.filter(({ code }) => OF_THE_GUARD.has(code)).map(({ code }) => ({ kind: 'notice', id: `${code}:${id}`, text: code, detail: target }));
  const unfitting = state === 'done' ? notes.filter(({ code }) => !OF_THE_GUARD.has(code)) : [];
  if (unfitting.length === 0) return ofGuard;
  return [...ofGuard, { kind: 'notice', id: `notes:${id}`, text: 'written-not-fitting', detail: target, because: { problems: unfitting.map(({ code }) => ({ code })) } }];
}

const FAILURE_LINE_CHARACTERS = 300;
/** What Atlas tells the agent where the person gave no reason; the row says already that the call was refused or failed. */
export const REFUSED_WITHOUT_A_REASON = 'The person refused this.';

/** Why a step failed: the first line of what it gave back, such as the reason for which auto mode denied it. */
export function failureOfStep({ id }: TalkLine, { returned }: KeptDetail): TalkEvent | null {
  const reason = returned?.text.split('\n').map((each) => each.trim()).find((each) => each !== '');
  return reason === undefined || reason === REFUSED_WITHOUT_A_REASON ? null : { kind: 'notice', id: `failure:${id}`, text: 'step-failed', detail: reason.slice(0, FAILURE_LINE_CHARACTERS) };
}

/** `rows` with each notice once, right under the row `after`, or at the end. */
export function withNotices(rows: TalkEvent[], after: string | null, notices: readonly TalkEvent[]): TalkEvent[] {
  // Each is put right under `after`, so the last one goes first.
  return (after === null ? notices : notices.toReversed()).reduce((shown, notice) => {
    const known = shown.findIndex(({ id }) => id === notice.id);
    if (known >= 0) return JSON.stringify(shown[known]) === JSON.stringify(notice) ? shown : shown.with(known, notice);
    const at = after === null ? -1 : shown.findLastIndex(({ id }) => id === after);
    return at < 0 ? [...shown, notice] : shown.toSpliced(at + 1, 0, notice);
  }, rows);
}

/** `rows` with `row` in the place of the one it changed, before the row `before`, or at the end. */
export function withRow(rows: readonly TalkEvent[], row: TalkEvent, before: string | null = null): TalkEvent[] {
  const at = rows.findLastIndex(({ id }) => id === row.id);
  if (at >= 0) return rows.with(at, row);
  const place = before === null ? -1 : rows.findLastIndex(({ id }) => id === before);
  return place < 0 ? [...rows, row] : rows.toSpliced(place, 0, row);
}

/** The entries of Claude Code's own list, as the panel's plan reads them; `null` where they were not told. */
export function planEntriesOf(detail: KeptDetail | null): unknown[] | null {
  if (detail?.given?.kind !== 'tool') return null;
  const { todos } = askedToolOf(detail.given, '').input;
  return Array.isArray(todos) ? todos.map((todo: unknown) => ({ priority: 'medium', ...(todo as object) })) : null;
}
