import {
  atlasCallIntent,
  parseAtlasToolCall,
  readToolPathArgument,
  type AcpEvent,
  type PendingPermission,
} from '@/features/acp-session';
import type { AgentCall, AgentVerb } from '@/widgets/ontology-map';

type ToolEvent = Extract<AcpEvent, { kind: 'tool' }>;

/** A tool call as the agent told it, before the folder says which concepts it is about. */
export interface TurnCall {
  id: string;
  verb: AgentVerb;
  status: AgentCall['status'];
  /** The concepts it names itself. */
  slugs: readonly string[];
  /** The concepts whose notes it writes, once it has finished well. */
  writes: readonly string[];
  /** The files it touches, as the agent wrote them. */
  paths: readonly string[];
  /** Whether finishing well changes those files. */
  editsPaths: boolean;
}

const SLUG_KEYS = ['slug', 'from', 'to', 'oldSlug', 'newSlug', 'fromSlug', 'intoSlug', 'projectSlug'] as const;

type Input = Readonly<Record<string, unknown>>;

const text = (value: unknown): string[] => (typeof value === 'string' && value.trim() !== '' ? [value.trim()] : []);
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap(text) : []);
const rows = (value: unknown): Input[] =>
  Array.isArray(value) ? value.filter((row): row is Input => row !== null && typeof row === 'object' && !Array.isArray(row)) : [];

type Said = Pick<TurnCall, 'verb' | 'slugs' | 'writes'>;

/** A new concept has no place yet, so its call stands where the concept will: at the one that holds it. */
function adding(concepts: readonly Input[]): Said {
  const holders = concepts.flatMap((row) => [...text(row.domain), ...texts(row.domains)]);
  const made = concepts.flatMap((row) => text(row.slug));
  return { verb: 'adding', slugs: holders.length > 0 ? holders : made, writes: made };
}

/** A relation is written in the note it starts from. */
function relation(verb: AgentVerb, relations: readonly Input[]): Said {
  return { verb, slugs: relations.flatMap((row) => [...text(row.from), ...text(row.to)]), writes: relations.flatMap((row) => text(row.from)) };
}

const named = (input: Input): string[] => [...SLUG_KEYS.flatMap((key) => text(input[key])), ...texts(input.slugs)];

/** Our own tools that write the folder, by what the person reads them as; every other one of ours reads. */
function atlasCall(intent: string, input: Input): Said {
  switch (intent) {
    case 'add_concept': return adding([input]);
    case 'add_concepts': return adding(rows(input.concepts));
    case 'add_relation': return relation('relating', [input]);
    case 'add_relations': return relation('relating', rows(input.relations));
    case 'remove_relation': return relation('unrelating', [input]);
    case 'replace_relation': return relation('editing', [input]);
    case 'delete_concept': return { verb: 'removing', slugs: named(input), writes: [] };
    case 'rename_concept': return { verb: 'renaming', slugs: named(input), writes: named(input) };
    case 'merge_concepts': return { verb: 'editing', slugs: named(input), writes: text(input.intoSlug) };
    case 'patch_concept': {
      const slugs = [...named(input), ...rows(input.patches).flatMap((row) => text(row.slug))];
      return { verb: 'editing', slugs, writes: slugs };
    }
    case 'reclassify_concept':
    case 'finalize_project_meaning':
    case 'connect_project_source':
    case 'disconnect_project_source':
      return { verb: 'editing', slugs: named(input), writes: named(input) };
    case 'absorb_document': return { verb: 'editing', slugs: [], writes: [] };
    default: return { verb: 'reading', slugs: named(input), writes: [] };
  }
}

const FILE_WRITES: ReadonlySet<string> = new Set(['edit', 'delete', 'move']);
/** A search or a command names where it looked, not what it worked on. */
const NO_PLACE: ReadonlySet<string> = new Set(['search', 'execute', 'fetch', 'think']);

function statusOf(status: string, running: boolean): AgentCall['status'] {
  if (status === 'completed') return 'done';
  if (status === 'failed' || status === 'cancelled') return 'failed';
  // A stop leaves the last calls without an end; they finished nothing.
  return running ? 'open' : 'failed';
}

function callOf(event: Pick<ToolEvent, 'id' | 'title' | 'toolKind' | 'status' | 'rawInput' | 'locations'>, running: boolean): TurnCall {
  const status = statusOf(event.status, running);
  const atlas = parseAtlasToolCall(event.title, event.rawInput);
  if (atlas) {
    const said = atlasCall(atlasCallIntent(atlas.name, event.rawInput), atlas.input ?? {});
    return { id: event.id, status, ...said, slugs: [...new Set(said.slugs)], paths: [], editsPaths: false };
  }
  const writes = FILE_WRITES.has(event.toolKind);
  const told = (event.locations ?? []).map((location) => location.path);
  const argument = readToolPathArgument(event.rawInput);
  const paths = NO_PLACE.has(event.toolKind) ? [] : told.length > 0 ? told : argument ? [argument] : [];
  return { id: event.id, status, verb: writes ? 'editing' : 'reading', slugs: [], writes: [], paths: [...new Set(paths)], editsPaths: writes };
}

/** Which request the events are on: the last thing the person sent. Null when nothing was sent. */
export function turnIdOf(events: readonly AcpEvent[]): string | null {
  return events.findLast((event) => event.kind === 'user')?.id ?? null;
}

/** The tool rows of the last request, in the order they started; a row told again by a loaded conversation is history. */
export function turnTools(events: readonly AcpEvent[]): ToolEvent[] {
  const from = events.findLastIndex((event) => event.kind === 'user');
  return events.slice(from + 1).filter((event): event is ToolEvent => event.kind === 'tool' && event.replayed !== true);
}

/** A request for approval can come before its call has a row of its own, or before the row says what it is about. */
export function turnCalls(tools: readonly ToolEvent[], pending: PendingPermission | null, running: boolean): TurnCall[] {
  const calls = tools.map((event) => callOf(event, running));
  const request = pending?.request;
  if (!request?.toolCallId) return calls;
  const row = calls.findIndex((call) => call.id === request.toolCallId);
  if (row >= 0 && (calls[row]!.slugs.length > 0 || calls[row]!.paths.length > 0)) return calls;
  const asked = callOf({
    id: request.toolCallId,
    title: request.toolName ?? request.title ?? '',
    toolKind: request.toolKind ?? 'other',
    status: 'pending',
    rawInput: request.rawInput,
    locations: request.statedPaths?.map((path) => ({ path, line: null })),
  }, running);
  return row >= 0 ? calls.with(row, asked) : [...calls, asked];
}
