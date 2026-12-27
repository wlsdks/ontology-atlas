import { atlasCallIntent, parseAtlasToolCall, readToolCommandArgument, readToolFallbackTarget, readToolPathArgument, type TalkEvent } from '@/features/agent-talk';
import { isBuildFromCodePrompt } from '@/features/first-run-starter';

import { canonicalToolTitle, commandRowWords, isToolLookup, labelWithoutRepeatedPath, toolLabel, withActInWords, withKindFallback, type ToolLabel } from '@/features/agent-talk';
import { ownValue } from '@/shared/lib/own-value';

/**
 * What the agent is doing right now, read only from what the turn has reported. With no open
 * tool call the turn is `thinking`, unless answer text is still arriving.
 */
export type TurnActivityKind = 'thinking' | 'reading' | 'searching' | 'writing' | 'running' | 'answering';

export interface TurnActivity {
  kind: TurnActivityKind;
  label: ToolLabel | null;
  target: string | null;
  /** Distinct concepts and relations this turn's finished vault writes report as written. */
  written: TurnWrites;
  /** A first-map turn's step, from the calls it made; absent on any other turn. */
  buildStep?: BuildStep;
}

/** Reading the code, writing concepts, linking relations, finishing the project's meaning. */
export type BuildStep = 1 | 2 | 3 | 4;
export const BUILD_STEPS = 4;
const FINISHING_TOOLS = new Set(['finalize_project_meaning']);

export interface TurnWrites {
  concepts: number;
  relations: number;
}

const SETTLED = new Set(['completed', 'failed', 'cancelled']);

/** Text counts as still arriving for this long after the turn's last update; the turn clock ticks once a second. */
export const TEXT_ARRIVING_MS = 2_500;

const KNOWN_TOOL_KIND: Readonly<Record<string, TurnActivityKind>> = {
  connect: 'reading',
  read: 'reading',
  readConstellation: 'reading',
  readSource: 'reading',
  readCode: 'reading',
  check: 'searching',
  checkPages: 'searching',
};

const PROTOCOL_KIND: Readonly<Record<string, TurnActivityKind>> = {
  read: 'reading',
  search: 'searching',
  fetch: 'searching',
  edit: 'writing',
  delete: 'writing',
  move: 'writing',
  execute: 'running',
};

type ToolEvent = Extract<TalkEvent, { kind: 'tool' }>;

const CONCEPT_WRITE_TOOLS = new Set(['add_concept', 'add_concepts', 'patch_concept', 'rename_concept', 'reclassify_concept', 'merge_concepts', 'absorb_document']);
const RELATION_WRITE_TOOLS = new Set(['add_relation', 'add_relations', 'replace_relation']);
/** How deep a result may sit inside the adapter's envelope (`result` → `content` → text block → JSON). */
const RESULT_DEPTH = 6;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function vaultWriteResult(raw: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > RESULT_DEPTH) return null;
  if (typeof raw === 'string') {
    try {
      return vaultWriteResult(JSON.parse(raw), depth + 1);
    } catch {
      return null;
    }
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const found = vaultWriteResult(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const record = asRecord(raw);
  if (!record || record.isError === true) return null;
  if ('ok' in record || Array.isArray(record.concepts) || Array.isArray(record.relations)) return record;
  for (const key of ['structuredContent', 'result', 'content', 'text', 'output']) {
    const found = record[key] === undefined ? null : vaultWriteResult(record[key], depth + 1);
    if (found) return found;
  }
  return null;
}

const wroteRow = (row: unknown) => asRecord(row)?.ok === true && asRecord(row)?.changed === true;

/** What a written row names, so a concept patched five times counts as one concept. */
function rowIdentity(row: Record<string, unknown>, fallback: string): string {
  if (typeof row.slug === 'string') return row.slug;
  if (typeof row.from === 'string' && typeof row.to === 'string') return `${row.from} ${String(row.type)} ${row.to}`;
  return fallback;
}

function writtenIdentities(result: Record<string, unknown>, callId: string): string[] {
  const rows = Array.isArray(result.concepts) ? result.concepts : Array.isArray(result.relations) ? result.relations : [result];
  return rows.flatMap((row, index) => {
    const record = asRecord(row);
    return record && wroteRow(record) ? [rowIdentity(record, `${callId}#${index}`)] : [];
  });
}

interface CallWrites {
  kind: keyof TurnWrites;
  identities: readonly string[];
}

/** What each finished call wrote. A call that changes is a new event object, so an entry never goes stale. */
const writesOfCall = new WeakMap<ToolEvent, CallWrites | null>();

function readCallWrites(event: ToolEvent): CallWrites | null {
  const call = parseAtlasToolCall(event.title, event.rawInput);
  const name = call ? atlasCallIntent(call.name, event.rawInput) : undefined;
  const kind = name && CONCEPT_WRITE_TOOLS.has(name) ? 'concepts' : name && RELATION_WRITE_TOOLS.has(name) ? 'relations' : null;
  const result = kind && vaultWriteResult(event.rawOutput);
  return kind && result ? { kind, identities: writtenIdentities(result, event.id) } : null;
}

function callWrites(event: ToolEvent): CallWrites | null {
  if (event.status !== 'completed') return null;
  let writes = writesOfCall.get(event);
  if (writes === undefined) {
    writes = readCallWrites(event);
    writesOfCall.set(event, writes);
  }
  return writes;
}

function kindOf(event: ToolEvent, label: ToolLabel): TurnActivityKind {
  // Every vault tool this table does not call a read or a search changes the folder.
  if (label.kind === 'known') return ownValue(KNOWN_TOOL_KIND, label.text) ?? 'writing';
  return ownValue(PROTOCOL_KIND, event.toolKind) ?? 'thinking';
}

export function turnActivity(
  events: readonly TalkEvent[],
  lastUserEventIndex: number,
  vaultServerName: string,
  /**
   * Whether the turn's last update is recent enough to call its text still arriving. An agent
   * that says a sentence and then goes quiet is thinking again, not writing.
   */
  textArriving: boolean,
): TurnActivity {
  const writtenSets = { concepts: new Set<string>(), relations: new Set<string>() };
  let open: ToolEvent | null = null;
  let last: TalkEvent | null = null;
  let finishing = false;
  for (let index = lastUserEventIndex + 1; index < events.length; index += 1) {
    const event = events[index];
    last = event;
    if (event.kind !== 'tool') continue;
    const writes = callWrites(event);
    if (writes) for (const identity of writes.identities) writtenSets[writes.kind].add(identity);
    if (!finishing && FINISHING_TOOLS.has(parseAtlasToolCall(event.title, event.rawInput)?.name ?? '')) finishing = true;
    if (!SETTLED.has(event.status)) open = event;
  }
  const written: TurnWrites = { concepts: writtenSets.concepts.size, relations: writtenSets.relations.size };
  const request = events[lastUserEventIndex];
  const buildStep: BuildStep | undefined = request?.kind === 'user' && isBuildFromCodePrompt(request.text)
    ? finishing ? 4 : written.relations > 0 ? 3 : written.concepts > 0 ? 2 : 1
    : undefined;
  const result = (activity: Omit<TurnActivity, 'buildStep'>): TurnActivity => (buildStep ? { ...activity, buildStep } : activity);
  if (open) {
    const title = canonicalToolTitle(open.title, open.rawInput);
    const label = withKindFallback(toolLabel(title, vaultServerName, open.rawInput), title, vaultServerName, open.toolKind);
    const command = commandRowWords(label, readToolCommandArgument(open.rawInput));
    if (command) return result({ kind: kindOf(open, command.label), label: command.label, target: command.target, written });
    const target = isToolLookup(label) ? null : readToolFallbackTarget(open.rawInput);
    const act = target?.kind === 'path' ? labelWithoutRepeatedPath(label, readToolPathArgument(open.rawInput)) : label;
    return result({ kind: kindOf(open, label), label: withActInWords(act, open.toolKind), target: target?.value ?? null, written });
  }
  const answering = textArriving && last?.kind === 'agent' && last.text.trim().length > 0;
  return result({ kind: answering ? 'answering' : 'thinking', label: null, target: null, written });
}
