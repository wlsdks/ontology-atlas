import { systemOf } from '../../model/checks-path/job-groups';
import type { CommandFact, HostSystem, JobVerdict, WhenFact } from '../../model/checks-path/checks-path-types';

/**
 * The words the Checks path draws from its model: lists of checks, a workflow's moment, a job's
 * verdict. Pure, over an injected `say`, so each sentence's parts are tested without a render.
 */

type Say = (key: string, values?: Record<string, string | number>) => string;

/** A list in a sentence shows this many entries, then "and N more" until opened. */
export const LIST_SHOWN = 6;

/** Path filters a When line names before "or N other paths". */
const PATHS_SHOWN = 2;

/** Events with a name in the catalogue; any other is written as the file writes it. */
const NAMED_EVENTS: ReadonlySet<string> = new Set([
  'pull_request',
  'pull_request_target',
  'merge_group',
  'push',
  'release',
  'schedule',
  'workflow_dispatch',
  'workflow_call',
]);

const SYSTEM_NAMES: Readonly<Record<HostSystem, string | null>> = Object.freeze({
  macos: 'macOS',
  windows: 'Windows',
  linux: 'Linux',
  unknown: null,
});

/** A check script reads as the command its hook writes, up to the script (`npm run lint`), never as the bare name. */
export function commandRowName(command: Pick<CommandFact, 'name' | 'checkScript' | 'tokens' | 'programLength'>): string {
  return command.checkScript ? command.tokens.slice(0, command.programLength).join(' ') : command.name;
}

/** A command's name in its row: another program's own word, since the command stands whole beside it. */
export function commandCellName(command: CommandFact): string {
  return command.kind === 'other' && !command.builds ? (command.tokens[0] ?? command.name) : commandRowName(command);
}

/** Each label once, first seen first: `cargo clippy` run three times is one check. O(n). */
export function distinctLabels(labels: readonly string[]): string[] {
  return [...new Set(labels)];
}

export function listShown(items: readonly string[], open: boolean): { shown: readonly string[]; more: number } {
  if (open || items.length <= LIST_SHOWN) return { shown: items, more: 0 };
  return { shown: items.slice(0, LIST_SHOWN), more: items.length - LIST_SHOWN };
}

/** `src-tauri/**` reads as the folder it names. */
function pathLabel(filter: string): string {
  return filter.replace(/\/\*\*$/, '/');
}

function pathsText(paths: readonly string[], say: Say): string {
  const shown = paths.slice(0, PATHS_SHOWN).map(pathLabel).join(', ');
  return paths.length > PATHS_SHOWN ? say('checks.path.pathsMore', { paths: shown, count: paths.length - PATHS_SHOWN }) : shown;
}

function eventText(event: string, when: WhenFact, say: Say): string {
  if (event === 'push' && when.branches.length > 0) return say('checks.path.event.pushTo', { branches: when.branches.join(', ') });
  if (event === 'push' && when.tags.length > 0) return say('checks.path.event.pushTags', { tags: when.tags.join(', ') });
  return NAMED_EVENTS.has(event) ? say(`checks.path.event.${event}`) : event;
}

/**
 * When a workflow or job runs, as at most two lines: its events (and "or by hand" for an extra
 * dispatch), then its path filters. Several facts are one workflow placed in two groups.
 */
export function whenLines(facts: readonly WhenFact[], say: Say): string[] {
  const events = distinctLabels(facts.flatMap((when) => when.events.map((event) => eventText(event, when, say))));
  const byHand = facts.some((when) => when.byHand) && !facts.some((when) => when.events.includes('workflow_dispatch'));
  const lines = [[...events, ...(byHand ? [say('checks.path.orByHand')] : [])].join(', ')];
  const paths = distinctLabels(facts.flatMap((when) => when.paths));
  const ignored = distinctLabels(facts.flatMap((when) => when.pathsIgnore));
  if (paths.length > 0) lines.push(say('checks.path.whenPaths', { paths: pathsText(paths, say) }));
  if (ignored.length > 0) lines.push(say('checks.path.whenPathsIgnore', { paths: pathsText(ignored, say) }));
  return lines;
}

/** The parts of a job `if:` that only hold a draft or a queued pull request back. */
const READINESS_TERMS = [
  /github\.event\.pull_request\.draft\s*==\s*false/g,
  /!\s*github\.event\.pull_request\.draft\b/g,
  /!\s*contains\(\s*github\.event\.pull_request\.labels\.\*\.name\s*,\s*'[^']*'\s*\)/g,
  /github\.event_name\s*[!=]=\s*'[^']*'/g,
  /github\.event\.pull_request\s*!=\s*null/g,
];

/**
 * True when a job's condition only waits for a pull request to be ready (not a draft, not held by a
 * label), so it reads as one sentence instead of the expression. Linear in the condition's length.
 */
export function readyOnly(condition: string): boolean {
  let rest = condition.replace(/^\s*\$\{\{/, '').replace(/\}\}\s*$/, '');
  for (const term of READINESS_TERMS) rest = rest.replace(term, '');
  return /^[\s()&|]*$/.test(rest);
}

export function systemName(system: HostSystem): string | null {
  return SYSTEM_NAMES[system];
}

/** `macOS (macos-15)`; a runner label Atlas cannot place is written alone. */
export function runsOnLabel(label: string): string {
  const name = systemName(systemOf(label));
  return name ? `${name} (${label})` : label;
}

/** The systems a job runs on in a cell's width: the first, and how many more; the labels as written on hover. */
export function runsOnCell(labels: readonly string[]): { text: string; title: string } {
  const names = [...new Set(labels.map((label) => systemName(systemOf(label)) ?? label))];
  const [first = '', ...rest] = names;
  return { text: rest.length > 0 ? `${first} +${rest.length}` : first, title: labels.map(runsOnLabel).join(', ') };
}

/** True where the runners tell more than the row's cell: several of them, a pinned version, or one Atlas cannot place. */
export function runsOnSaysMore(labels: readonly string[]): boolean {
  return labels.length > 1 || labels.some((label) => !/^(?:ubuntu|macos|windows)-latest$/.test(label));
}

export interface VerdictSentence {
  key: string;
  values: Record<string, string>;
  /** The placeholder that holds a list of checks, drawn with "and N more" past `LIST_SHOWN`. */
  list: { name: string; items: readonly string[] } | null;
}

/** A list of checks under its own label, one chip each. */
export interface VerdictList {
  labelKey: string;
  items: readonly string[];
}

export interface VerdictText {
  sentences: VerdictSentence[];
  lists: VerdictList[];
}

/**
 * Why a job sits in its group, in reading order: another system, then what only CI runs and what
 * runs before push too (a partly local job counts them in one sentence and lists them under two
 * labels), the scripts Atlas does not read, and any tool push runs with other arguments.
 */
export function verdictText(verdict: JobVerdict, host: HostSystem): VerdictText {
  const sentences: VerdictSentence[] = [];
  const lists: VerdictList[] = [];
  const hostName = systemName(host);
  const other = verdict.otherSystems[0];
  if (other !== undefined && hostName) {
    sentences.push({ key: 'checks.path.otherSystem', values: { system: systemName(systemOf(other)) ?? other, host: hostName }, list: null });
  }
  const ciOnly = distinctLabels(verdict.ciOnlyChecks.map((check) => check.label));
  const local = distinctLabels(verdict.localChecks.map((check) => check.label));
  if (verdict.mark === 'partlyLocal' && ciOnly.length > 0 && local.length > 0) {
    sentences.push({ key: 'checks.path.partlyCount', values: { local: String(local.length), total: String(ciOnly.length + local.length) }, list: null });
    lists.push({ labelKey: 'checks.path.mark.ciOnly', items: ciOnly }, { labelKey: 'checks.path.mark.local', items: local });
  } else {
    if (ciOnly.length > 0) sentences.push({ key: 'checks.path.ciOnlyWhy', values: {}, list: { name: 'commands', items: ciOnly } });
    if (verdict.mark === 'local') {
      sentences.push({ key: 'checks.path.localWhy', values: { hook: distinctLabels(verdict.localChecks.map((check) => check.where)).join(', ') }, list: null });
    } else if (local.length > 0) {
      sentences.push({ key: 'checks.path.alsoLocal', values: {}, list: { name: 'checks', items: local } });
    }
  }
  if (verdict.unreadScripts.length > 0) {
    sentences.push({ key: 'checks.path.cantTellJob', values: {}, list: { name: 'script', items: distinctLabels(verdict.unreadScripts) } });
  }
  if (verdict.sameToolOtherArgs.length > 0) {
    sentences.push({ key: 'checks.path.sameToolOtherArgs', values: { tool: verdict.sameToolOtherArgs.join(', ') }, list: null });
  }
  return { sentences, lists };
}

/** A name an older `check-programs.yml` cut short with three dots reads as the command it names. */
export function checkName(name: string, command: string): string {
  return name.endsWith('...') ? command : name;
}
