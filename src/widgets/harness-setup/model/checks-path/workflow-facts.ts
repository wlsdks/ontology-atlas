import type { CommandFact } from './checks-path-types';
import { isRecord, readYaml } from './read-yaml';

/**
 * A GitHub Actions workflow read as facts: its triggers with their filters, and per job its name,
 * runner, event rule, remaining condition and commands as written. Nothing is evaluated.
 */

export interface EventFilter {
  branches: readonly string[] | null;
  branchesIgnore: readonly string[] | null;
  tags: readonly string[] | null;
  tagsIgnore: readonly string[] | null;
  paths: readonly string[] | null;
  pathsIgnore: readonly string[] | null;
}

/** The events a job's `if:` lets it run on: only these, or every event except these. */
export interface EventRule {
  only: readonly string[] | null;
  except: readonly string[];
}

export interface JobFacts {
  id: string;
  name: string;
  runsOn: readonly string[];
  events: EventRule;
  /** The rest of the job's `if:` after its event-name part; it runs only when this holds. */
  condition: string | null;
  commands: readonly CommandFact[];
}

export type WorkflowFacts =
  | { path: string; file: string; readable: false }
  | {
      path: string;
      file: string;
      readable: true;
      name: string;
      /** Event name to its filters, in the order the file writes them. */
      triggers: ReadonlyMap<string, EventFilter>;
      jobs: readonly JobFacts[];
    };

export interface CommandReader {
  commands: (text: string) => CommandFact[];
  uses: (target: string) => CommandFact;
}

const NO_FILTER: EventFilter = Object.freeze({ branches: null, branchesIgnore: null, tags: null, tagsIgnore: null, paths: null, pathsIgnore: null });
const EVERY_EVENT: EventRule = Object.freeze({ only: null, except: [] });

function stringList(value: unknown): string[] | null {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string | number => typeof item === 'string' || typeof item === 'number').map(String);
}

function eventFilter(value: unknown): EventFilter {
  if (!isRecord(value)) return NO_FILTER;
  return {
    branches: stringList(value.branches),
    branchesIgnore: stringList(value['branches-ignore']),
    tags: stringList(value.tags),
    tagsIgnore: stringList(value['tags-ignore']),
    paths: stringList(value.paths),
    pathsIgnore: stringList(value['paths-ignore']),
  };
}

function triggersOf(on: unknown): Map<string, EventFilter> {
  const triggers = new Map<string, EventFilter>();
  if (typeof on === 'string') {
    triggers.set(on, NO_FILTER);
  } else if (Array.isArray(on)) {
    for (const event of on) if (typeof event === 'string') triggers.set(event, NO_FILTER);
  } else if (isRecord(on)) {
    for (const [event, value] of Object.entries(on)) triggers.set(event, eventFilter(value));
  }
  return triggers;
}

function scalarText(value: unknown): string | null {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : null;
}

/** A matrix key's values, from its list and its `include` entries, first seen first. */
function matrixValues(matrix: unknown, key: string): string[] {
  if (!isRecord(matrix)) return [];
  const values: string[] = [];
  const add = (value: unknown) => {
    const text = scalarText(value);
    if (text !== null && !values.includes(text)) values.push(text);
  };
  if (Array.isArray(matrix[key])) for (const value of matrix[key]) add(value);
  if (Array.isArray(matrix.include)) for (const entry of matrix.include) if (isRecord(entry)) add(entry[key]);
  return values;
}

const MATRIX_EXPRESSION = /\$\{\{\s*matrix\.([A-Za-z0-9_-]+)\s*\}\}/g;
const WHOLE_MATRIX_EXPRESSION = /^\$\{\{\s*matrix\.([A-Za-z0-9_-]+)\s*\}\}$/;

/** `Unit ${{ matrix.shard }}/3` over shards 1–3 reads `Unit 1–3/3`. */
function spellMatrix(text: string, matrix: unknown): string {
  return text.replace(MATRIX_EXPRESSION, (expression, key: string) => {
    const values = matrixValues(matrix, key);
    if (values.length === 0) return expression;
    return values.length === 1 ? values[0] : `${values[0]}–${values[values.length - 1]}`;
  });
}

function runnerLabels(value: unknown, matrix: unknown): string[] {
  const labels = isRecord(value) ? stringList(value.labels) ?? stringList(value.group) ?? [] : stringList(value) ?? [];
  return labels.flatMap((label) => {
    const whole = WHOLE_MATRIX_EXPRESSION.exec(label.trim());
    if (whole) {
      const values = matrixValues(matrix, whole[1]);
      return values.length > 0 ? values : [label];
    }
    return [spellMatrix(label, matrix)];
  });
}

/** Splits at `operator` outside parentheses and quotes. O(length). */
function splitTopLevel(text: string, operator: '&&' | '||'): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let quote: string | null = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === "'" || char === '"') quote = char;
    else if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    else if (depth === 0 && text.startsWith(operator, index)) {
      parts.push(text.slice(start, index).trim());
      start = index + operator.length;
      index += operator.length - 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

/**
 * `((a))` reads `a`; `(a) || (b)` stays. One pass pairs each `(` with its `)` outside `'…'`, then
 * the outer layers peel from both ends at once: O(length). `work.scanned` counts the characters read, for its test.
 */
export function withoutOuterParens(text: string, work: { scanned: number } = { scanned: 0 }): string {
  const closerOf = new Int32Array(text.length).fill(-1);
  const open: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    work.scanned += 1;
    if (text[index] === "'") {
      const close = text.indexOf("'", index + 1);
      const end = close === -1 ? text.length - 1 : close;
      work.scanned += end - index;
      index = end;
    } else if (text[index] === '(') open.push(index);
    else if (text[index] === ')' && open.length > 0) closerOf[open.pop()!] = index;
  }
  const isSpace = (index: number) => /\s/.test(text[index]);
  let start = 0;
  let end = text.length - 1;
  for (;;) {
    while (start <= end && isSpace(start)) start += 1;
    while (end >= start && isSpace(end)) end -= 1;
    work.scanned += 1;
    if (start >= end || text[start] !== '(' || closerOf[start] !== end) break;
    start += 1;
    end -= 1;
  }
  return text.slice(start, end + 1);
}

/** An `if:` longer than this is quoted, not read: real conditions are a few hundred characters. */
export const MAX_CONDITION_LENGTH = 4096;

const EVENT_COMPARISON = /^github\.event_name\s*(==|!=)\s*'([^']*)'$/;
const EVENT_COMPARISON_REVERSED = /^'([^']*)'\s*(==|!=)\s*github\.event_name$/;
/** Status checks say whether earlier jobs passed, not when this one runs. */
const STATUS_ONLY = new Set(['always()', 'success()', '!cancelled()']);

function eventAtom(text: string): EventRule | null {
  const forward = EVENT_COMPARISON.exec(text);
  const reversed = forward ? null : EVENT_COMPARISON_REVERSED.exec(text);
  if (!forward && !reversed) return null;
  const operator = forward ? forward[1] : reversed![2];
  const event = forward ? forward[2] : reversed![1];
  return operator === '==' ? { only: [event], except: [] } : { only: null, except: [event] };
}

function union(left: EventRule, right: EventRule): EventRule {
  if (left.only !== null && right.only !== null) return { only: [...new Set([...left.only, ...right.only])], except: [] };
  if (left.only === null && right.only === null) return { only: null, except: left.except.filter((event) => right.except.includes(event)) };
  const listed = (left.only ?? right.only)!;
  const excepted = left.only === null ? left.except : right.except;
  return { only: null, except: excepted.filter((event) => !listed.includes(event)) };
}

function intersection(left: EventRule, right: EventRule): EventRule {
  if (left.only !== null && right.only !== null) return { only: left.only.filter((event) => right.only!.includes(event)), except: [] };
  if (left.only === null && right.only === null) return { only: null, except: [...new Set([...left.except, ...right.except])] };
  const listed = (left.only ?? right.only)!;
  const excepted = left.only === null ? left.except : right.except;
  return { only: listed.filter((event) => !excepted.includes(event)), except: [] };
}

/** A disjunction of `github.event_name` comparisons as one rule; null when anything else appears. */
function eventDisjunction(text: string): EventRule | null {
  let rule: EventRule | null = null;
  for (const atom of splitTopLevel(text, '||')) {
    const atomRule = eventAtom(withoutOuterParens(atom));
    if (atomRule === null) return null;
    rule = rule === null ? atomRule : union(rule, atomRule);
  }
  return rule;
}

/**
 * A job `if:` as the events it allows plus what else it requires. Only top-level `&&` parts that
 * compare `github.event_name` alone are applied; any other part is quoted, never evaluated.
 */
export function jobCondition(value: unknown): { events: EventRule; condition: string | null } {
  const text = scalarText(value);
  if (text === null) return { events: EVERY_EVENT, condition: null };
  if (text.length > MAX_CONDITION_LENGTH) return { events: EVERY_EVENT, condition: `${text.slice(0, MAX_CONDITION_LENGTH)}…` };
  const expression = /^\$\{\{([\s\S]*)\}\}$/.exec(text.trim())?.[1] ?? text;
  let events = EVERY_EVENT;
  const rest: string[] = [];
  for (const part of splitTopLevel(expression.trim(), '&&')) {
    const conjunct = withoutOuterParens(part);
    if (STATUS_ONLY.has(conjunct.replace(/\s+/g, ''))) continue;
    const rule = eventDisjunction(conjunct);
    if (rule === null) rest.push(conjunct);
    else events = intersection(events, rule);
  }
  return { events, condition: rest.length > 0 ? rest.join(' && ') : null };
}

const CHECKING_WORDS = new Set(['lint', 'linter', 'test', 'tests', 'check', 'checks', 'audit', 'scan', 'analyze', 'codeql']);
const HANDLING_WORDS = new Set(['setup', 'install', 'upload', 'download', 'cache', 'publish', 'report', 'reporter', 'results', 'comment']);

/** Whether a published action's name says it checks code (`golangci/golangci-lint-action`), not that it prepares or reports. */
function isCheckingAction(target: string): boolean {
  const words = target.replace(/@.*$/, '').toLowerCase().split(/[^a-z0-9]+/);
  return words.some((word) => CHECKING_WORDS.has(word)) && !words.some((word) => HANDLING_WORDS.has(word));
}

function jobCommands(job: Record<string, unknown>, reader: CommandReader): CommandFact[] {
  if (typeof job.uses === 'string') return [reader.uses(job.uses)];
  if (!Array.isArray(job.steps)) return [];
  return job.steps.flatMap((step) => {
    if (!isRecord(step)) return [];
    if (typeof step.run === 'string') return reader.commands(step.run);
    if (typeof step.uses === 'string' && (step.uses.startsWith('./') || isCheckingAction(step.uses))) return [reader.uses(step.uses)];
    return [];
  });
}

function jobFacts(id: string, job: unknown, reader: CommandReader): JobFacts | null {
  if (!isRecord(job)) return null;
  const matrix = isRecord(job.strategy) ? job.strategy.matrix : undefined;
  const name = typeof job.name === 'string' && job.name.trim() !== '' ? spellMatrix(job.name, matrix) : id;
  return { id, name, runsOn: runnerLabels(job['runs-on'], matrix), ...jobCondition(job.if), commands: jobCommands(job, reader) };
}

export function workflowFacts(path: string, text: string, reader: CommandReader): WorkflowFacts {
  const file = path.slice(path.lastIndexOf('/') + 1);
  const parsed = readYaml(text);
  if (!parsed.ok || !isRecord(parsed.value)) return { path, file, readable: false };
  const workflow = parsed.value;
  const jobs = isRecord(workflow.jobs)
    ? Object.entries(workflow.jobs).flatMap(([id, job]) => jobFacts(id, job, reader) ?? [])
    : [];
  return {
    path,
    file,
    readable: true,
    name: typeof workflow.name === 'string' && workflow.name.trim() !== '' ? workflow.name : file,
    triggers: triggersOf(workflow.on),
    jobs,
  };
}
