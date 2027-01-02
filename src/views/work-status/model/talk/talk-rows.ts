import type { AnswerGiven, AskedQuestion, Brief, Does, LineBody, Step, StepState, TalkLine, TalkTurn, TalkView, WithReport } from '@/shared/contract/task-asks';

export type StepBody = Extract<LineBody, { kind: 'step' }>;
export type StepLine = TalkLine & { body: StepBody };
/** What a row of steps did. */
export type Act = 'changed' | 'ran' | 'read' | 'used';
/** In the order their rows stand. */
const ACTS: readonly Act[] = ['changed', 'ran', 'read', 'used'];

/** The steps of one kind between two texts, folded to one row. */
export interface StepsOfKind {
  /** The same as long as the row is the same one. */
  key: string;
  act: Act;
  /** Files, or steps where they name none. */
  count: number;
  /** File names without their folder, a command as it was written, or tools. */
  names: readonly string[];
  /** How many `names` leaves out. */
  more: number;
  failed: number;
  /** Every command that failed went through later, letter for letter the same. */
  passedSince: boolean;
  /** `null` where a step did not say how many lines it changed. */
  lines: { added: number; removed: number } | null;
  steps: readonly StepLine[];
}

export type TalkRow =
  /** `added` is the request for a report that Atlas put behind the person's words. */
  | { kind: 'person'; id: string; text: string; added: string | null; /** Said with a refusal. */ isReason?: boolean }
  /** `line`: whose words they are, as a message not heard whole has several rows. `original` is what was written, where `text` stands masked. `told`: the report that `text` ends in, and its other words. */
  | { kind: 'words'; id: string; line: string; text: string; original?: string; told?: WithReport }
  /** What was done after one sentence of the agent. */
  | StepsRow
  | { kind: 'picks'; id: string; picks: readonly { question: string; answer: string }[] }
  /** `notLetGo`: a step refused with no answer heard here, so nobody can tell whether the person or a rule did it. */
  | { kind: 'record'; id: string; said: 'refused' | 'asked' | 'notLetGo'; about: string; isBackInTerminal: boolean }
  /** `became` is `asked` where nobody can tell what was answered. */
  | { kind: 'plan'; id: string; became: 'planAllowed' | 'planKept' | 'asked'; about: string; plan: string; isBackInTerminal: boolean }
  /** `from` and `to` are the times it lies between, as far as they are known. */
  | { kind: 'gap'; id: string; line: string; from: string | null; to: string | null };

export interface StepsRow {
  kind: 'steps';
  id: string;
  /** The sentence that says what they are for; `null` where the agent said none, or more than one line can hold. */
  said: string | null;
  /** The steps that are over, by what they did. */
  kinds: readonly StepsOfKind[];
  /** Every step in the order they began, one that runs too. */
  steps: readonly StepLine[];
  /** Those the person was asked about and let go. */
  allowed: readonly string[];
}

/** What was said and done from one message to the agent to the next. */
export interface TalkGroup {
  id: string;
  /** The message it begins with, where that is here. */
  opening: string | null;
  rows: readonly TalkRow[];
  lines: readonly TalkLine[];
  turn: TalkTurn | undefined;
  /** The message its turn was answered with; `null` while the turn runs, and where it ended without one. */
  answer: string | null;
  /** When its turn was answered, and how long that took from the message on. */
  end: { at: string; tookMs: number | null } | null;
  /** Its turn runs, or waits for the person. */
  isOpen: boolean;
  /** The person stopped its turn. */
  isStopped: boolean;
}

const ACT_OF: Record<Does, Act> = { change: 'changed', run: 'ran', read: 'read', search: 'used', agent: 'used', other: 'used' };
export const actOf = ({ does }: Pick<Step, 'does'>): Act => ACT_OF[does];

export const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1) || path;
const distinct = (names: readonly string[]): string[] => [...new Set(names)];
const isDone = ({ body }: StepLine): boolean => body.state === 'done';
const lengthOf = ({ body: { startedAt, endedAt } }: StepLine): number => (startedAt === null || endedAt === null ? -1 : Date.parse(endedAt) - Date.parse(startedAt));

/** What one step was about: its command, its files from the task's folder, or its tool with what that was for. */
export function aboutStep({ does, command, files, tool, description }: Step): string {
  if (does === 'run' && command !== null) return command;
  if ((does === 'change' || does === 'read') && files.length > 0) return files.join(', ');
  return [tool, description ?? command ?? files.join(', ')].filter(Boolean).join(' ');
}

/** Both of two names; of more the first, and how many are left. */
const upToTwo = (names: readonly string[]) => (names.length > 2 ? { names: names.slice(0, 1), more: names.length - 1 } : { names, more: 0 });

function named(act: Act, steps: readonly StepLine[]): Pick<StepsOfKind, 'count' | 'names' | 'more'> {
  if (act === 'ran') {
    const longest = steps.reduce((one, other) => (lengthOf(other) > lengthOf(one) ? other : one));
    return { count: steps.length, names: [aboutStep(longest.body.step)], more: steps.length - 1 };
  }
  if (act === 'used') return { count: steps.length, ...(steps.length === 1 ? { names: [aboutStep(steps[0]!.body.step)], more: 0 } : upToTwo(distinct(steps.map(({ body }) => body.step.tool)))) };
  // A change that failed changed no file; where all did, the row says of which files.
  const done = act === 'changed' ? steps.filter(isDone) : [];
  const counted = done.length > 0 ? done : steps;
  const files = distinct(counted.flatMap(({ body }) => body.step.files));
  const nameless = counted.filter(({ body }) => body.step.files.length === 0);
  return { count: files.length + nameless.length, ...upToTwo([...files.map(fileName), ...nameless.map(({ body }) => aboutStep(body.step))]) };
}

function linesOf(act: Act, steps: readonly StepLine[]): StepsOfKind['lines'] {
  const changes = act === 'changed' ? steps.filter(isDone).map(({ body }) => body.step.changed) : [];
  const counted = changes.filter((each) => each !== null);
  if (counted.length === 0 || counted.length < changes.length) return null;
  return { added: counted.reduce((sum, { added }) => sum + added, 0), removed: counted.reduce((sum, { removed }) => sum + removed, 0) };
}

/** Of a cut command nobody can tell here whether another one is the same. */
export const isRunAgain = ({ body: { step } }: StepLine, later: readonly StepLine[]): boolean =>
  step.command !== null && !step.isCut && later.some((other) => isDone(other) && !other.body.step.isCut && other.body.step.command === step.command);

/** `later`: every step after each, among which a command that failed may have gone through. */
function rowOf(key: string, act: Act, own: readonly StepLine[], since: readonly StepLine[] = []): StepsOfKind {
  const failed = own.flatMap((line, at) => (line.body.state === 'failed' ? [{ line, later: [...own.slice(at + 1), ...since] }] : []));
  const passedSince = act === 'ran' && failed.length > 0 && failed.every(({ line, later }) => isRunAgain(line, later));
  return { key, act, ...named(act, own), failed: failed.length, passedSince, lines: linesOf(act, own), steps: own };
}

/** What failed of all of it, and whether all of that went through later, which only a command can. */
export const failuresOf = (kinds: readonly StepsOfKind[]): { failed: number; passedSince: boolean } => ({
  failed: kinds.reduce((sum, kind) => sum + kind.failed, 0),
  passedSince: kinds.some((kind) => kind.failed > 0) && kinds.every((kind) => kind.failed === 0 || kind.passedSince),
});

/** `since`: every step of the turn that came after these. */
const kindsOf = (steps: readonly StepLine[], since: readonly StepLine[]): StepsOfKind[] =>
  ACTS.flatMap((act) => {
    const own = steps.filter(({ body }) => actOf(body.step) === act);
    return own.length === 0 ? [] : [rowOf(act, act, own, since)];
  });

/** One subagent's steps in the order they were done, those of one kind in a row as one: it says no words between them. */
export function recordOf(lines: readonly TalkLine[], subagent: string): { rows: StepsOfKind[]; now: StepLine | null } {
  const steps = lines.flatMap((line) => (line.body.kind === 'step' && line.body.step.helper?.id === subagent ? [line as StepLine] : []));
  const over = steps.filter(({ body }) => body.state !== 'runs');
  const parts: { from: number; own: StepLine[] }[] = [];
  over.forEach((line, at) => {
    const last = parts.at(-1);
    if (last && actOf(last.own[0]!.body.step) === actOf(line.body.step)) last.own.push(line);
    else parts.push({ from: at, own: [line] });
  });
  return {
    rows: parts.map(({ from, own }) => rowOf(own[0]!.id, actOf(own[0]!.body.step), own, over.slice(from + own.length))),
    now: steps.findLast(({ body }) => body.state === 'runs') ?? null,
  };
}

const firstLine = (text: string): string => text.split('\n').find((line) => line.trim() !== '')?.replace(/^#+\s+/, '').trim() ?? '';
const aboutBrief = (asked: Brief): string =>
  asked.kind === 'leave' ? aboutStep(asked.step) : firstLine(asked.kind === 'plan' ? asked.plan : (asked.questions[0]?.text ?? ''));

const picksOf = (questions: readonly AskedQuestion[], picked: readonly (readonly string[])[]) => questions.map(({ text }, at) => ({ question: text, answer: picked[at]?.join(', ') ?? '' }));

export type AnswerBody = Extract<LineBody, { kind: 'answer' }>;

export const isAllowed = ({ kind }: AnswerGiven): boolean => kind === 'allowed' || kind === 'allowed-as-offered';

/** Of a plan answered in the terminal, the step it was asked for tells the answer: it goes through only with a yes. */
export function planBecame(answer: AnswerGiven, step: StepState | undefined): 'planAllowed' | 'planKept' | 'asked' {
  if (isAllowed(answer) || step === 'done') return 'planAllowed';
  return answer.kind === 'refused' || step === 'refused' ? 'planKept' : 'asked';
}

/** What the person wrote, without what Atlas put behind it. */
const ownWords = ({ text, added }: Extract<LineBody, { kind: 'person' }>) => (added === null ? text : text.trimEnd().slice(0, -added.length).trimEnd());

/** What stays of a question that is over. An allowed one leaves its step alone. */
function answerRows(id: string, { asked, answer, step }: AnswerBody, stateOf: ReadonlyMap<string, StepState>): TalkRow[] {
  const about = aboutBrief(asked);
  const said = (reason: string): TalkRow[] => (reason.trim() === '' ? [] : [{ kind: 'person', id: `${id} reason`, text: reason, added: null, isReason: true }]);
  if (asked.kind === 'plan') {
    const became = planBecame(answer, step === null ? undefined : stateOf.get(step));
    const plan: TalkRow = { kind: 'plan', id, became, about, plan: asked.plan, isBackInTerminal: became === 'asked' && answer.kind === 'elsewhere' };
    return answer.kind === 'refused' ? [plan, ...said(answer.reason)] : [plan];
  }
  switch (answer.kind) {
    case 'allowed': case 'allowed-as-offered': return [];
    case 'chose': return asked.kind === 'choice' ? [{ kind: 'picks', id, picks: picksOf(asked.questions, answer.picked) }] : [];
    case 'refused': return [{ kind: 'record', id, said: 'refused', about, isBackInTerminal: false }, ...said(answer.reason)];
    case 'elsewhere': return [{ kind: 'record', id, said: 'asked', about, isBackInTerminal: true }];
    case 'unknown': return [{ kind: 'record', id, said: 'asked', about, isBackInTerminal: false }];
  }
}

/** A message with its missing parts. A part the turn may never have said is not told as missing. */
function wordsRows(id: string, saidAt: string | null, { text, shown, told, heard }: Extract<LineBody, { kind: 'words' }>, turn: TalkTurn | undefined): TalkRow[] {
  const said: TalkRow[] = text.trim() === '' ? [] : [{ kind: 'words', id, line: id, text: shown ?? text, ...(shown === null ? {} : { original: text }), ...(told ? { told } : {}) }];
  if (heard.kind !== 'not-whole') return said;
  const gap = (at: number): TalkRow => ({ kind: 'gap', id: `${id} gap ${at}`, line: id, from: null, to: saidAt });
  if (heard.behind.length === 0) return turn?.ended?.kind === 'whole' ? [...said, gap(0)] : said;
  return [...said, ...heard.behind.flatMap((part, at): TalkRow[] => [gap(at), { kind: 'words', id: `${id} part ${at}`, line: id, text: part }])];
}

/** Whether the row of the answer says what became of the step it was asked for. */
const tellsOfStep = ({ asked, answer }: AnswerBody): boolean => asked.kind === 'plan' || answer.kind === 'refused' || answer.kind === 'chose' || (answer.kind === 'elsewhere' && asked.kind === 'choice');

/** Longer than this a sentence is read as text and heads no row. */
const LONGEST_SENTENCE = 160;
const BEGINS_A_BLOCK = /^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||```|~~~)/;
const HOLDS_A_LINK = /\]\(|https?:/;

/** A single line of prose, which can stand as the head of what was done after it. */
function sentenceOf(text: string): string | null {
  const said = text.trim();
  return said === '' || said.length > LONGEST_SENTENCE || said.includes('\n') || BEGINS_A_BLOCK.test(said) || HOLDS_A_LINK.test(said) ? null : said;
}

const isRunning = ({ body }: StepLine): boolean => body.state === 'runs';

/** A sentence heads the steps that follow it. One that nothing was done after is read as text, unless the agent may still do it. */
function headed(rows: readonly TalkRow[], isOver: boolean): TalkRow[] {
  const made: TalkRow[] = [];
  rows.forEach((row, at) => {
    const last = made.at(-1);
    if (row.kind === 'steps' && last?.kind === 'steps' && last.said !== null && last.steps.length === 0) {
      made[made.length - 1] = { ...row, id: last.id, said: last.said };
      return;
    }
    // A head is pressed to open its steps, so what is masked stands as text, with the press that shows it.
    const said = row.kind === 'words' && row.original === undefined && row.told === undefined && row.id === row.line && !(isOver && at === rows.length - 1) ? sentenceOf(row.text) : null;
    made.push(said === null ? row : { kind: 'steps', id: row.id, said, kinds: [], steps: [], allowed: [] });
  });
  return made.map((row, at) => (row.kind === 'steps' && row.said !== null && row.steps.length === 0 && at < made.length - 1 ? { kind: 'words', id: row.id, line: row.id, text: row.said } : row));
}

function rowsOf(lines: readonly TalkLine[], turn: TalkTurn | undefined): TalkRow[] {
  const told = new Set(lines.flatMap(({ body }) => (body.kind === 'answer' && body.step !== null && tellsOfStep(body) ? [body.step] : [])));
  const allowed = new Set(lines.flatMap(({ body }) => (body.kind === 'answer' && body.asked.kind === 'leave' && body.step !== null && isAllowed(body.answer) ? [body.step] : [])));
  const stateOf = new Map(lines.flatMap(({ id, body }) => (body.kind === 'step' ? [[id, body.state] as const] : [])));
  const all = lines.filter((line): line is StepLine => line.body.kind === 'step');
  const rows: TalkRow[] = [];
  let stretch: { id: string; steps: StepLine[] } | null = null;
  const close = () => {
    if (stretch && stretch.steps.length > 0) {
      const end = all.indexOf(stretch.steps.at(-1)!) + 1;
      rows.push({ kind: 'steps', id: stretch.id, said: null, kinds: kindsOf(stretch.steps.filter((line) => !isRunning(line)), all.slice(end)), steps: stretch.steps, allowed: stretch.steps.flatMap(({ id }) => (allowed.has(id) ? [id] : [])) });
    }
    stretch = null;
  };
  for (const line of lines) {
    const { id, saidAt, body } = line;
    if (body.kind === 'step' && (body.state !== 'refused' || told.has(id))) {
      // Its id is that of its first step, shown yet or not, so a row stays the same one while steps end.
      stretch ??= { id, steps: [] };
      if (!told.has(id)) stretch.steps.push(line as StepLine);
      continue;
    }
    const own: TalkRow[] =
      body.kind === 'step' ? [{ kind: 'record', id, said: 'notLetGo', about: aboutStep(body.step), isBackInTerminal: false }]
      : body.kind === 'person' ? [{ kind: 'person', id, text: ownWords(body), added: body.added }]
      : body.kind === 'words' ? wordsRows(id, saidAt, body, turn)
      : body.kind === 'answer' ? answerRows(id, body, stateOf)
      : [{ kind: 'gap', id, line: id, from: body.sinceAt, to: saidAt }];
    if (own.length === 0) continue;
    close();
    rows.push(...own);
  }
  close();
  return headed(rows, turn === undefined || turn.ended !== null);
}

/** The lines parted before each message that begins a turn, and where a turn begins without one. */
function parted(lines: readonly TalkLine[]): TalkLine[][] {
  const parts: TalkLine[][] = [];
  let turn: string | null = null;
  for (const line of lines) {
    const isAnother = line.turn !== null && line.turn !== turn;
    const begins = parts.length === 0 || (line.body.kind === 'person' ? line.turn === null || isAnother : isAnother && turn !== null);
    if (begins) parts.push([line]);
    else parts.at(-1)!.push(line);
    if (begins || line.turn !== null) turn = line.turn;
  }
  return parts;
}

/** When a turn was answered, and how long it took from the message that asked. */
export function endOf(turn: TalkTurn | undefined): TalkGroup['end'] {
  if (turn === undefined || turn.endedAt === null) return null;
  return { at: turn.endedAt, tookMs: turn.askedAt === null ? null : Math.max(0, Date.parse(turn.endedAt) - Date.parse(turn.askedAt)) };
}

interface HeldGroup { lines: readonly TalkLine[]; turn: TalkTurn | undefined; group: TalkGroup }
const isSame = (held: HeldGroup, lines: readonly TalkLine[], turn: TalkTurn | undefined) =>
  held.turn?.ended?.kind === turn?.ended?.kind && held.turn?.endedAt === turn?.endedAt && held.turn?.askedAt === turn?.askedAt && held.turn?.startedAt === turn?.startedAt && (held.turn === undefined) === (turn === undefined) && held.lines.length === lines.length && held.lines.every((line, at) => line === lines[at]);

const isSameSteps = (before: StepsRow, now: StepsRow) =>
  before.said === now.said && before.allowed.length === now.allowed.length && before.kinds.every(({ passedSince }, at) => passedSince === now.kinds[at]?.passedSince) && before.steps.length === now.steps.length && before.steps.every(({ id, body }, at) => id === now.steps[at]!.id && body === now.steps[at]!.body);

/** Rows whose steps did not change keep the object they were drawn from, so one more word draws one row. */
function kept(before: readonly TalkRow[], now: TalkRow[]): TalkRow[] {
  const steps = new Map(before.flatMap((row) => (row.kind === 'steps' ? [[row.id, row] as const] : [])));
  return now.map((row) => {
    const same = row.kind === 'steps' ? steps.get(row.id) : undefined;
    return same && row.kind === 'steps' && isSameSteps(same, row) ? same : row;
  });
}

/** A part nobody heard behind the last words is of them, and one that stands by itself is not. */
const answerIn = (rows: readonly TalkRow[], line: string): string | null => (rows.some((row) => row.kind === 'words' && row.line === line) ? line : null);

/** Folds a conversation again and again; a part in which nothing changed stays the same object. */
export function createTalkGroups(): (talk: Pick<TalkView, 'lines' | 'turns'>) => readonly TalkGroup[] {
  let held = new Map<string, HeldGroup>();
  return ({ lines, turns }) => {
    const turnOf = new Map(turns.map((turn) => [turn.id, turn]));
    const next = new Map<string, HeldGroup>();
    for (const part of parted(lines)) {
      const first = part[0]!;
      const turn = turnOf.get(part.findLast((line) => line.turn !== null)?.turn ?? '');
      const before = held.get(first.id);
      const opening = first.body.kind === 'person' ? ownWords(first.body) : null;
      if (before && isSame(before, part, turn)) {
        next.set(first.id, before);
        continue;
      }
      const rows = kept(before?.group.rows ?? [], rowsOf(part, turn));
      const last = rows.at(-1);
      const answer = turn?.ended?.kind === 'whole' && last?.kind === 'words' || last?.kind === 'gap' ? answerIn(rows, last.line) : null;
      next.set(first.id, { lines: part, turn, group: { id: first.id, opening, rows, lines: part, turn, answer, end: answer === null ? null : endOf(turn), isOpen: turn !== undefined && turn.ended === null, isStopped: turn?.ended?.kind === 'stopped' } });
    }
    held = next;
    return [...next.values()].map(({ group }) => group);
  };
}

/** What a step came to, where that is not the usual. Of one nothing told of, nothing is said. */
export const cameTo = (state: StepState): 'failed' | 'refused' | 'stopped' | null => (state === 'failed' || state === 'refused' || state === 'stopped' ? state : null);
