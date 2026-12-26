import type { AskedQuestion, Field, Wanted } from '@/shared/contract/task-asks';

import { asPlainRecord } from '../adapter-json';
import { atlasToolMode } from '../permissions/atlas-tool-policy';
import { PATH_ARGUMENT_KEYS, type AcpPermissionRequest } from '../permissions/permission-request';
import { VAULT_MCP_SERVER_NAME } from '../runtime-wiring/vault-mcp-server';
import type { AskOfTalk } from './talk-contract';
import { argumentOf, kindOfTool, pageToolName, wholePath } from './talk-tools';

export const ALLOW_ONCE = 'allow-once';
export const REFUSE = 'refuse';
export const CHOSEN = 'chosen';

const YES_OR_NO: AcpPermissionRequest['options'] = [
  { optionId: ALLOW_ONCE, kind: 'allow_once', name: null },
  { optionId: REFUSE, kind: 'reject_once', name: null },
];
/** No option of a choice allows anything, so no rule can answer one. */
const PICKS: AcpPermissionRequest['options'] = [
  { optionId: CHOSEN, kind: 'answer', name: null },
  { optionId: REFUSE, kind: 'reject_once', name: null },
];

const given = (fields: readonly Field[]): Record<string, unknown> => Object.fromEntries(fields.map((field) => [field.name, argumentOf(field)]));

/** The tool of a request and what it was given, by the names Claude Code gives them. */
export function askedToolOf(what: Exclude<Wanted, { kind: 'choice' }>, folder: string): { tool: string; input: Record<string, unknown> } {
  switch (what.kind) {
    // The named parts come last: no other argument can stand in their place.
    case 'command': return { tool: 'Bash', input: { ...given(what.others), command: what.command, ...(what.description ? { description: what.description } : {}), ...(what.inBackground ? { run_in_background: true } : {}), ...(what.limitMs === null ? {} : { timeout: what.limitMs }) } };
    case 'edit': return { tool: 'Edit', input: { ...given(what.others), file_path: wholePath(what.file, folder), old_string: what.before, new_string: what.after, ...(what.everywhere ? { replace_all: true } : {}) } };
    case 'write': return { tool: 'Write', input: { ...given(what.others), file_path: wholePath(what.file, folder), content: what.text } };
    case 'tool': return { tool: what.name, input: given(what.fields) };
    case 'plan': return { tool: 'ExitPlanMode', input: { plan: what.plan } };
  }
}

function pathIn(input: Record<string, unknown>, folder: string): string | null {
  for (const key of PATH_ARGUMENT_KEYS) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) return wholePath(value, folder);
  }
  return null;
}

const TITLE_BY_KIND: Readonly<Record<string, string>> = { read: 'Read', edit: 'Edit' };

/** What the page's rules and its card read of a question of Claude Code's. */
export function requestOf(ask: AskOfTalk, { folder, sessionId }: { folder: string; sessionId: string }): AcpPermissionRequest {
  const { what } = ask;
  const common = { requestId: ask.id, sessionId, toolCallId: ask.step ?? ask.id, statedPaths: [] };
  if (what.kind === 'choice') {
    return {
      ...common, title: what.questions[0]?.text ?? null, toolName: 'AskUserQuestion', toolKind: 'other', filePath: null, rawInput: {}, reviewKind: 'permission', options: PICKS,
      onlyPerson: 'choice', questions: what.questions,
    };
  }
  const { tool, input: drawn } = askedToolOf(what, folder);
  const { arguments: raw } = ask;
  const whole = raw && !raw.isCut ? readWhole(raw.json) : null;
  // A tool the table does not know may name its file under any name, so nothing but the whole of it is judged.
  const isCut = raw?.isCut === true || (raw !== undefined && whole === null);
  const rawInput = what.kind === 'tool' && whole ? whole : { ...whole, ...drawn };
  const toolName = pageToolName(tool, ask.isAtlas === true);
  const toolKind = kindOfTool(tool);
  const filePath = pathIn(rawInput, folder);
  return {
    ...common,
    title: what.kind === 'command' ? what.command : filePath !== null ? TITLE_BY_KIND[toolKind] ?? toolName : toolName,
    toolName,
    toolKind,
    filePath,
    rawInput: what.kind === 'command' && ask.elsewhere !== null ? { ...rawInput, cwd: ask.elsewhere } : rawInput,
    reviewKind: atlasToolMode(toolName, VAULT_MCP_SERVER_NAME) === 'write' ? 'ontology-write' : 'permission',
    options: YES_OR_NO,
    ...(what.kind === 'plan' ? { onlyPerson: 'plan' as const } : isCut ? { onlyPerson: 'cut' as const } : {}),
  };
}

function readWhole(json: string): Record<string, unknown> | null {
  try {
    return asPlainRecord(JSON.parse(json));
  } catch {
    return null;
  }
}

/** Whether picks answer every question asked, each with something Claude Code can read. */
export const answersAll = (questions: readonly AskedQuestion[], picked: readonly (readonly string[])[]): boolean =>
  picked.length === questions.length && picked.every((each, at) => each.length > 0 && (questions[at]!.takesSeveral || each.length === 1) && each.every((words) => words.trim() !== ''));
