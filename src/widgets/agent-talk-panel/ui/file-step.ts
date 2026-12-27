import {
  canonicalToolTitle,
  readToolCommandArgument,
  segmentsBelow,
  VAULT_MCP_SERVER_NAME,
  type TalkEvent,
} from '@/features/agent-talk';

import { toolPathInFolder } from '../model/organization-turn/tool-path';

type TalkToolEvent = Extract<TalkEvent, { kind: 'tool' }>;

/** What a file tool did to which kind of file, in the product's words instead of the tool's own name. */
export interface FileStep {
  act: 'read' | 'write' | 'change';
  /** `page`: a wiki page. `source`: an original under `sources/`. `file`: any other, or one the tool does not name. */
  object: 'page' | 'source' | 'file';
  /** The path below the folder; null when the tool names none there. */
  path: string | null;
}

const ATLAS_READ_SOURCE = `mcp__${VAULT_MCP_SERVER_NAME}__read_source`;
const WRITES_A_WHOLE_FILE = /^write\b/i;

/** Whether `path`, below the folder, is a page the wiki opens; `_template.md` and `_log.md` are its own files. */
export function isWikiPagePath(path: string): boolean {
  return /^wiki\/.+\.md$/i.test(path) && !path.slice(path.lastIndexOf('/') + 1).startsWith('_');
}

function objectOf(path: string | null): FileStep['object'] {
  if (path === null) return 'file';
  if (isWikiPagePath(path)) return 'page';
  return path.startsWith('sources/') ? 'source' : 'file';
}

/** Codex names a file only in the call's `locations`, Claude in its arguments; several name no single file. */
function pathOf(event: TalkToolEvent, folder: string): string | null {
  const named = toolPathInFolder(event.rawInput, folder);
  if (named || event.locations?.length !== 1) return named;
  const segments = segmentsBelow(folder, event.locations[0]!.path);
  return segments && segments.length > 0 && !segments.includes('..') ? segments.join('/').normalize('NFC') : null;
}

function readStep(event: TalkToolEvent, folder: string | null): FileStep | null {
  const title = canonicalToolTitle(event.title, event.rawInput).trim();
  const kind = event.toolKind.trim().toLowerCase();
  const fromAtlas = title === ATLAS_READ_SOURCE;
  // Another server's tool keeps its own name, and a shell command is shown as the command it is.
  if (!fromAtlas && (title.startsWith('mcp__') || (kind !== 'read' && kind !== 'edit') || readToolCommandArgument(event.rawInput))) return null;
  const path = folder ? pathOf(event, folder) : null;
  if (fromAtlas || kind === 'read') return path === null ? null : { act: 'read', object: objectOf(path), path };
  return { act: WRITES_A_WHOLE_FILE.test(title) ? 'write' : 'change', object: objectOf(path), path };
}

/** An event is replaced whenever its call changes, so a step cached per event never goes stale. */
const steps = new WeakMap<TalkToolEvent, { folder: string | null; step: FileStep | null }>();

/** The call as a step on one file, or null for a call that is not one: a command, a search, an Atlas map tool. */
export function fileStepOf(event: TalkToolEvent, folder: string | null): FileStep | null {
  const cached = steps.get(event);
  if (cached && cached.folder === folder) return cached.step;
  const step = readStep(event, folder);
  steps.set(event, { folder, step });
  return step;
}
