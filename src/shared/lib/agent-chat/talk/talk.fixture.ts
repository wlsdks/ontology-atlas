import type { LineBody, OpenAsk, Step, StepState, TalkLine, TalkTurn, TalkView, Wanted } from '@/shared/contract/task-asks';

export const START = Date.parse('2026-12-24T07:00:00.000Z');
export const momentAt = (seconds: number) => new Date(START + seconds * 1000).toISOString();

export const talkOf = (patch: Partial<TalkView> = {}): TalkView => ({
  hears: 'yes', lastHeardAt: null, asksFirst: null, stands: 'no-turn', runsWith: { mode: null, model: null }, notBegun: null, turns: [], hasUnheardPast: false, letGo: 0, earlier: 0, lines: [], asks: [], sending: null, stopping: null, ...patch,
});
export const turnOf = (id: string, patch: Partial<TalkTurn> = {}): TalkTurn => ({ id, startedAt: momentAt(0), askedAt: momentAt(0), endedAt: null, ended: null, files: 0, added: 0, removed: 0, uncounted: 0, undo: null, ...patch });
export const lineOf = (id: string, body: LineBody, turn: string | null = 'one'): TalkLine => ({ id, turn, saidAt: momentAt(0), body });
export const saidOf = (text: string): LineBody => ({ kind: 'words', text, shown: null, told: null, heard: { kind: 'whole' } });
export const askedOf = (text: string): LineBody => ({ kind: 'person', text, added: null, written: 'elsewhere' });
export const did = (step: Partial<Step>, state: StepState = 'done', from: number | null = 0, to: number | null = 1): LineBody => ({
  kind: 'step', step: { tool: 'Bash', isAtlas: false, does: 'run', files: [], command: null, description: null, changed: null, helper: null, isCut: false, ...step },
  state, startedAt: from === null ? null : momentAt(from), endedAt: state === 'runs' || to === null ? null : momentAt(to), returned: 'nothing', heldBack: null, notes: [],
});
export const changed = (file: string, added: number, removed: number, state: StepState = 'done') => did({ tool: 'Edit', does: 'change', files: [file], changed: { added, removed } }, state);
export const ran = (command: string, state: StepState = 'done', from: number | null = 0, to: number | null = 1) => did({ command }, state, from, to);
export const readOf = (file: string) => did({ tool: 'Read', does: 'read', files: [file] });
const TOOL_OF: Readonly<Partial<Record<Wanted['kind'], string>>> = { command: 'Bash', edit: 'Edit', write: 'Write', plan: 'ExitPlanMode', choice: 'AskUserQuestion' };
export const askOf = (id: string, what: Wanted, patch: Partial<OpenAsk> = {}): OpenAsk => ({
  id, askedAt: null, answerable: 'here', step: `step-${id}`, helper: null, elsewhere: null, tool: what.kind === 'tool' ? what.name : TOOL_OF[what.kind]!, isAtlas: false, offers: [], what, ...patch,
});
