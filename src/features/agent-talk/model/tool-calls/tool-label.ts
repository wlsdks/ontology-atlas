/**
 * Turns a tool-call line into words a person reads. The wired-in server's tools are translated by
 * meaning; other servers' tools show as is with only the prefix stripped, since a guess would lie.
 */

import { HAND_SERVER_NAME } from '@/shared/config';
import { ownValue } from '@/shared/lib/own-value';

import { atlasCallIntent } from '@/shared/lib/agent-chat/atlas-tool-call';

/**
 * Every advertised tool must be listed: the inventory contract test reads `TOOLS_FOR_LIST`.
 * Tools may share a word, but the object (source, history, code) stays distinct.
 */
const VAULT_TOOL_KEYS: Readonly<Record<string, string>> = {
  connection_info: 'connect',
  startup: 'connect',

  list_concepts: 'read',
  list_kinds: 'read',
  get_concept: 'read',
  get_concepts: 'read',
  query_ontology: 'read',
  find_backlinks: 'read',
  find_neighbors: 'read',
  find_path: 'read',
  get_constellation: 'readConstellation',

  // Reads of something that is not the graph. The object is the whole information here.
  read_source: 'readSource',
  index_project: 'readCode',
  infer_imports: 'readCode',
  analyze_repo_structure: 'readCode',
  inspect_architecture: 'readCode',

  validate_vault: 'check',
  validate_wiki: 'checkPages',

  add_concept: 'addNode',
  add_concepts: 'addNode',
  patch_concept: 'editNode',
  rename_concept: 'renameNode',
  merge_concepts: 'mergeNodes',
  delete_concept: 'deleteNode',
  add_relation: 'addRelation',
  add_relations: 'addRelation',
  remove_relation: 'removeRelation',
  compile_ontology: 'compile',
  absorb_document: 'absorb',
  connect_project_source: 'connectSource',
  disconnect_project_source: 'disconnectSource',
  finalize_project_meaning: 'judgeMeaning',

  start_ticket: 'startTicket',
  update_ticket: 'updateTicket',
};

/** Two calls read as another when one argument says so (see `atlasCallIntent`). */
const INTENT_LABEL_KEYS: Readonly<Record<string, string>> = {
  replace_relation: 'replaceRelation',
  reclassify_concept: 'reclassifyNode',
};

/** The calls by which an agent uses the person's apps. */
const HAND_PREFIX = `mcp__${HAND_SERVER_NAME}__`;
const HAND_TOOL_KEYS: Readonly<Record<string, string>> = {
  look: 'lookInApp',
  press: 'pressInApp',
  write: 'writeInApp',
  set: 'setInApp',
  menu: 'menuInApp',
  key: 'keyInApp',
};

export const isHandTool = (name: string | null | undefined): boolean => name?.trim().startsWith(HAND_PREFIX) === true;

/** The labels this table uses, for the contract that binds it to the server's own inventory. */
export const VAULT_TOOL_LABEL_KEYS: readonly string[] = [
  ...new Set([...Object.values(VAULT_TOOL_KEYS), ...Object.values(INTENT_LABEL_KEYS), 'findTools', 'askPerson', 'showPlan', ...Object.values(HAND_TOOL_KEYS)]),
];

export interface ToolLabel {
  /**
   * Words a person reads. An i18n key under `agentTalk.tool` (`known`), under
   * `agentTalk.toolKind` (`kind`), or the raw name.
   */
  text: string;
  /**
   * `known` = a tool whose meaning we know · `kind` = only the protocol's kind of the call is
   * known · `raw` = only the name is shown.
   */
  kind: 'known' | 'kind' | 'raw';
}

/** An agent's lookup of its own tools, by the names Claude and Codex give it: it reads and changes nothing of the person's. */
export const TOOL_LOOKUPS: ReadonlySet<string> = new Set(['ToolSearch', 'tool_search']);

const TOOL_LOOKUP_LABEL: ToolLabel = { kind: 'known', text: 'findTools' };

/** Claude Code's own names for a question to the person and for its plan. */
const PERSON_FACING_TOOL_KEYS: Readonly<Record<string, string>> = { AskUserQuestion: 'askPerson', ExitPlanMode: 'showPlan' };

/** Such a call's argument is a query in the agent's own syntax, so no row shows it. */
export function isToolLookup(label: ToolLabel): boolean {
  return label.kind === TOOL_LOOKUP_LABEL.kind && label.text === TOOL_LOOKUP_LABEL.text;
}

const TALK_TOOL_KIND_WORDS = ['read', 'edit', 'delete', 'move', 'search', 'execute', 'fetch'] as const;

/**
 * A call on our own server that the table does not know reads as its protocol `kind`, not its
 * function name. Other servers' tools keep their own names.
 */
export function withKindFallback(
  label: ToolLabel,
  title: string,
  vaultServerName: string,
  toolKind: string | null | undefined,
): ToolLabel {
  if (label.kind !== 'raw' || !isVaultTool(title, vaultServerName)) return label;
  const kind = (TALK_TOOL_KIND_WORDS as readonly string[]).includes(toolKind ?? '') ? toolKind! : null;
  return kind ? { kind: 'kind', text: kind } : label;
}

/** A file tool's name as an agent titles its call before or beside the file it names. */
const BARE_FILE_ACT = /^(?:read|write|edit|delete|move)(?: files?)?$/i;

/** The names Claude Code's own search tools have, which are commands of a shell to whoever knows them. */
const BARE_SEARCH = /^(?:grep|glob)$/i;

/** A title that says only what the protocol's `kind` already says reads as that kind, in the app's language. */
export function withActInWords(label: ToolLabel, toolKind: string | null | undefined): ToolLabel {
  if (label.kind === 'raw' && BARE_SEARCH.test(label.text.trim())) return { kind: 'kind', text: 'search' };
  if (label.kind !== 'raw' || !BARE_FILE_ACT.test(label.text.trim())) return label;
  const kind = TALK_TOOL_KIND_WORDS.find((word) => word === toolKind);
  return kind ? { kind: 'kind', text: kind } : label;
}

/** Codex's two spellings of an MCP call: `mcp.<server>.<tool>`, and `<server>: <tool>` in newer adapters. */
const CODEX_MCP_TITLE = /^(?:mcp\.([^.]+)\.([^.]+)|([^\s:]+): (\S+))$/;

/**
 * Codex titles ordinary commands as well, so either Codex spelling becomes
 * `mcp__<server>__<tool>` only when the call's own envelope names the same tool.
 */
export function canonicalToolTitle(title: string, rawInput: unknown): string {
  const codex = CODEX_MCP_TITLE.exec(title.trim());
  if (!codex || !rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) return title;
  const server = codex[1] ?? codex[3];
  const tool = codex[2] ?? codex[4];
  const envelope = rawInput as Record<string, unknown>;
  return envelope.server === server && envelope.tool === tool ? `mcp__${server}__${tool}` : title;
}

/**
 * `mcp__atlas-vault__add_concept` → `{ kind: 'known', text: 'addNode' }`
 * `mcp__other__do_thing`          → `{ kind: 'raw',   text: 'do_thing' }`
 * `Terminal`                      → `{ kind: 'raw',   text: 'Terminal' }`
 */
/**
 * Whether this call went to the vault server we wired in. It sits beside `toolLabel` because both
 * turn on the same prefix; `tool-outcome.ts` uses it to tell a result count `total` from another field.
 */
export function isVaultTool(title: string, vaultServerName: string): boolean {
  return title.trim().startsWith(`mcp__${vaultServerName}__`);
}

/** Atlas's own server as the connect button registers it with a program, in the name each program gives its tools. */
const REGISTERED_PREFIXES = ['mcp__ontology-atlas__', 'mcp__ontology_atlas__'];

export function toolLabel(title: string, vaultServerName: string, rawInput?: unknown): ToolLabel {
  const trimmed = title.trim();
  if (!trimmed) return { kind: 'raw', text: '' };
  if (TOOL_LOOKUPS.has(trimmed)) return TOOL_LOOKUP_LABEL;
  const personFacing = ownValue(PERSON_FACING_TOOL_KEYS, trimmed);
  if (personFacing) return { kind: 'known', text: personFacing };

  // Words alone: `isVaultTool` still tells what the run itself was handed.
  const ourPrefix = [`mcp__${vaultServerName}__`, ...REGISTERED_PREFIXES].find((prefix) => trimmed.startsWith(prefix));
  if (ourPrefix !== undefined) {
    const bare = trimmed.slice(ourPrefix.length);
    const known = ownValue(VAULT_TOOL_KEYS, bare);
    if (known) {
      const intent = atlasCallIntent(bare, rawInput);
      return { kind: 'known', text: ownValue(INTENT_LABEL_KEYS, intent) ?? known };
    }
    // Our server but not in this table — meaning the tool set grew. Nothing is
    // invented; only the name is shown (and we chose that name, so it still reads).
    return { kind: 'raw', text: bare };
  }

  const ofTheHand = isHandTool(trimmed) ? ownValue(HAND_TOOL_KEYS, trimmed.slice(HAND_PREFIX.length)) : undefined;
  if (ofTheHand) return { kind: 'known', text: ofTheHand };

  // Someone else's MCP tool: strip only the server prefix from `mcp__<server>__<tool>`.
  const foreign = /^mcp__[^_]+(?:_[^_]+)*?__(.+)$/.exec(trimmed);
  if (foreign) return { kind: 'raw', text: foreign[1] };

  return { kind: 'raw', text: trimmed };
}

/**
 * A raw label drops the path the row already names in its target slot, keeping the verb. It cuts only
 * when the label ends with the adapter's path argument, or with the end of it from a folder boundary
 * (`Read sources/a.md` for `/vault/sources/a.md`); otherwise it is left as it arrived.
 */
export function labelWithoutRepeatedPath(label: ToolLabel, path: string | null): ToolLabel {
  if (label.kind !== 'raw' || !path) return label;
  const text = label.text.trim();
  const target = path.trim();
  if (!target) return label;
  const named = repeatedPathStart(text, target);
  if (named === null) return label;
  // A separator between the verb and the path is part of the repetition, not of the verb.
  const head = text.slice(0, named).replace(/[\s:·\-–—]+$/u, '').trim();
  return head ? { kind: 'raw', text: head } : label;
}

/**
 * Where the title's trailing mention of `path` starts: the whole argument, or a word-initial tail of
 * the title that the argument ends with at a folder boundary. The earliest such start wins, so the
 * longest mention is cut. Null when the title does not end with the file it names.
 */
function repeatedPathStart(text: string, path: string): number | null {
  if (text.endsWith(path)) return text.length - path.length;
  for (let start = 1; start < text.length; start += 1) {
    if (!/\s/u.test(text[start - 1] ?? '') || /\s/u.test(text[start] ?? '')) continue;
    const tail = text.slice(start);
    if (path.endsWith(`/${tail}`) || path.endsWith(`\\${tail}`)) return start;
  }
  return null;
}

/**
 * A command call is titled with the command itself, which its `command` argument repeats, often
 * inside a shell wrapper. The row then names the act and keeps the title as the one command shown.
 */
export function commandRowWords(label: ToolLabel, command: string | null): { label: ToolLabel; target: string } | null {
  if (label.kind !== 'raw' || !command) return null;
  const title = label.text.replace(/\s+/g, ' ').trim();
  if (!title || !command.replace(/\s+/g, ' ').includes(title)) return null;
  return { label: { kind: 'kind', text: 'execute' }, target: title };
}
