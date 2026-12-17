/**
 * The open folder's name commands and the source search, answered by the app's own Rust code through
 * `site-data serve`, for a bridge in jsdom: the plain-function form of the browser fakes
 * `tests/e2e/fake-name-search-commands.ts` and `tests/e2e/fake-source-search.ts`. What the app keeps per
 * window (the open, its revision, the newest number of each request kind) is kept per bridge here.
 * A command fails with a string, as the native bridge delivers it.
 */
import { SEARCH_LIMIT_MAX, SNAPSHOT_BYTES_MAX, SNAPSHOT_CHANGE_VERSION } from '@/shared/lib/open-vault/open-vault-protocol';

import { answerNameSearch } from '../../scripts/design/look/search-program.mjs';
import { askServeProgram } from '../../scripts/design/look/source-text-program.mjs';

const SEARCHES = new Set([
  'open_vault_search',
  'open_vault_name_filter',
  'open_vault_rank_projects',
  'open_vault_similar_title',
  'open_vault_rank_documents',
  'open_vault_question_desk',
]);
const QUERY_BYTES_MAX = 4096;

interface Stamped {
  stamp: { openId: number; revision: number; request: number };
  query?: string;
  title?: string;
  list?: string;
  limit?: number;
  bodies?: unknown;
  question?: string;
  rootPath?: string;
}

/** A file as the desk carries it: its time and its bytes. */
export type CarriedFile = { mtimeMs: number; bytes: Uint8Array };

const base64Of = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

export function createOpenVaultNames(folderFiles: () => Iterable<[string, CarriedFile]>) {
  let open: { openId: number; revision: number; snapshot: number; newest: Map<string, number> } | null = null;
  let lastOpenId = 0;
  let newestSourceSearch = 0;

  const kindOf = (command: string, request: Stamped) => {
    if (command === 'open_vault_name_filter') return `${command}:${request.list}`;
    if (command === 'open_vault_question_desk') return request.question === undefined ? `${command}:read` : command;
    return command === 'open_vault_rank_documents' && request.bodies ? `${command}:bodies` : command;
  };

  const acceptSnapshot = async (args: unknown) => {
    const body = ArrayBuffer.isView(args) ? new Uint8Array(args.buffer, args.byteOffset, args.byteLength) : null;
    if (!body || body.length > SNAPSHOT_BYTES_MAX) throw 'snapshot-malformed';
    const isChange = body[0] === SNAPSHOT_CHANGE_VERSION;
    const misfit = () => {
      const head = new DataView(body.buffer, body.byteOffset, body.byteLength);
      if (open?.openId !== head.getUint32(1, true)) return 'stale-open';
      return open.revision === head.getUint32(5, true) ? null : 'stale-revision';
    };
    if (isChange && body.length < 9) throw 'snapshot-malformed';
    const early = isChange ? misfit() : null;
    if (early) throw early;
    const answered = await answerNameSearch({ command: 'open_vault_snapshot', bytes: base64Of(body), ...(isChange ? { base: open?.snapshot } : {}) });
    if ('error' in answered) throw answered.error;
    const late = isChange ? misfit() : null;
    if (late) throw late;
    const { snapshot, openId } = answered.ok as { snapshot: number; openId: number };
    if (openId === 0) open = { openId: (lastOpenId += 1), revision: 1, snapshot, newest: new Map() };
    else if (open?.openId !== openId) throw 'stale-open';
    else {
      open.revision += 1;
      open.snapshot = snapshot;
    }
    return { openId: open.openId, revision: open.revision };
  };

  const search = async (command: string, args: unknown) => {
    const { request } = args as { request: Stamped };
    if (command !== 'open_vault_search' && new TextEncoder().encode(request.query ?? request.title ?? request.question ?? '').length > QUERY_BYTES_MAX) throw 'search-malformed';
    const { openId, revision, request: number } = request.stamp;
    if (open?.openId !== openId) throw 'stale-open';
    if (open.revision !== revision) throw 'stale-revision';
    const numbers = open.newest;
    const kind = kindOf(command, request);
    if (number <= (numbers.get(kind) ?? 0)) throw 'cancelled';
    numbers.set(kind, number);
    const asked = request.limit !== undefined ? { ...request, limit: Math.min(request.limit, SEARCH_LIMIT_MAX) } : request;
    const files = command === 'open_vault_question_desk'
      ? { files: Object.fromEntries([...folderFiles()].map(([path, file]) => [path, { mtimeMs: file.mtimeMs, bytes: base64Of(file.bytes) }])) }
      : {};
    const answered = await answerNameSearch({ command, snapshot: open.snapshot, request: asked, ...files });
    if (numbers.get(kind) !== number || numbers !== open?.newest) throw 'cancelled';
    if ('error' in answered) throw answered.error;
    if (command !== 'open_vault_name_filter') return answered.ok;
    return Uint8Array.from(Buffer.from(String(answered.ok), 'base64')).buffer;
  };

  const searchSources = async (args: unknown, fileAt: (path: string) => CarriedFile | undefined) => {
    const { number, needle, paths, progress } = args as {
      number: number;
      needle: string;
      paths: string[];
      progress: { onmessage(landed: { read: number[]; hits: unknown[] }): void };
    };
    if (number <= newestSourceSearch) throw 'cancelled';
    newestSourceSearch = number;
    const answers = await Promise.all(paths.map(async (relativePath, file) => {
      const carried = fileAt(relativePath);
      const answered = carried && (await askServeProgram({ command: 'search_source_units', relativePath, needle, mtimeMs: carried.mtimeMs, content: [...carried.bytes] }));
      const found = answered && 'ok' in answered ? answered.ok : null;
      const hits = found ? [{ file, ...(found as object) }] : [];
      if (number === newestSourceSearch) progress.onmessage({ read: [file], hits });
      return hits;
    }));
    if (number !== newestSourceSearch) throw 'cancelled';
    return { hits: answers.flat(), capped: false };
  };

  return {
    /** Whether `command` is one of the open folder's name commands. */
    answers: (command: string) => command === 'open_vault_snapshot' || SEARCHES.has(command),
    invoke: (command: string, args: unknown) => (command === 'open_vault_snapshot' ? acceptSnapshot(args) : search(command, args)),
    searchSources,
    closeSourceSearch(args: unknown) {
      newestSourceSearch = Math.max(newestSourceSearch, (args as { number: number }).number);
    },
  };
}
