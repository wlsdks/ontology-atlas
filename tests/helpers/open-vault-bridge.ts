/**
 * The open folder, the searches of its names and the source search, answered by the app's own Rust
 * code through `site-data serve`, for a bridge in jsdom: the plain-function form of the browser fakes
 * `tests/e2e/fake-open-folder.ts`, `fake-name-search-commands.ts` and `fake-source-search.ts`. What the app keeps per
 * window (the open, its revision, the newest number of each request kind) is kept per bridge here.
 * A command fails with a string, as the native bridge delivers it.
 */
import { SEARCH_LIMIT_MAX, type FolderMessage } from '@/shared/lib/open-vault/open-vault-protocol';

import { askHeldFolder, changeOpenFolder, HELD_FOLDER_QUESTIONS, resyncOpenFolder, startOpenFolder } from '../../scripts/design/look/open-folder-program.mjs';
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
const FOLDER_COMMANDS = new Set(['open_vault_start', 'open_vault_check', 'open_vault_resync', 'open_vault_part_taken']);
const QUESTIONS = new Set(HELD_FOLDER_QUESTIONS);
const QUERY_BYTES_MAX = 4096;

type MessageChannelEnd = { onmessage(message: FolderMessage): void };
type FolderAnswer = Awaited<ReturnType<typeof startOpenFolder>>;
type FolderTold = Extract<FolderAnswer, { ok: unknown }>['ok'];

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

/** A file of the bridge's folder: its time and its bytes. */
export type CarriedFile = { mtimeMs: number; bytes: Uint8Array };

const base64Of = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

export function createOpenVaultBridge(folderFiles: () => Iterable<[string, CarriedFile]>) {
  let open: {
    openId: number;
    revision: number;
    snapshot: number;
    newest: Map<string, number>;
    messages: MessageChannelEnd;
    /** The window that opened it; none in a test without a page. */
    page: typeof globalThis.window;
    /** What Rust was told the folder holds. */
    files: Map<string, CarriedFile>;
  } | null = null;
  let newestSourceSearch = 0;

  const kindOf = (command: string, request: Stamped) => {
    if (command === 'open_vault_name_filter') return `${command}:${request.list}`;
    if (command === 'open_vault_question_desk') return request.question === undefined ? `${command}:read` : command;
    return command === 'open_vault_rank_documents' && request.bodies ? `${command}:bodies` : command;
  };

  /**
   * Hands the open's channel what Rust told, and keeps the number its names are held under. A page
   * that has gone hears nothing: Rust can answer after the test's page is closed, or its window torn down.
   */
  const tell = (told: FolderTold) => {
    if (!open || told.openId !== open.openId || open.page !== globalThis.window || open.page?.closed) return;
    for (const message of told.messages) open.messages.onmessage(message as FolderMessage);
    const last = told.messages.at(-1);
    if (!last) return;
    open.revision = last.revision;
    if (told.snapshot !== undefined) open.snapshot = told.snapshot;
  };

  const okOf = (answered: FolderAnswer): FolderTold => {
    if ('error' in answered) throw answered.error;
    return answered.ok;
  };

  /** One question at a time, so the messages of two changes reach the channel in their order. */
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = last.then(run);
    last = next.catch(() => undefined);
    return next;
  };

  /** The files the app's walk would read, as `open-folder-program.mjs` sends them; hidden ones are left out. */
  const walked = () => new Map([...folderFiles()].filter(([path]) => !path.split('/').some((part) => part.startsWith('.'))));

  const start = (args: unknown) => {
    const page = globalThis.window;
    return inTurn(async () => {
      const files = walked();
      const told = okOf(await startOpenFolder([...files].map(([relativePath, file]) => ({ relativePath, mtimeMs: file.mtimeMs, content: file.bytes }))));
      open = { openId: told.openId, revision: 1, snapshot: 0, newest: new Map(), messages: (args as { messages: MessageChannelEnd }).messages, page, files };
      tell(told);
      return { openId: told.openId, revision: 1 };
    });
  };

  /** Tells the open every file that differs from what it holds, as the watcher and a safety check do. */
  const tellChanges = () =>
    inTurn(async () => {
      if (!open) return 0;
      const before = open.files;
      const files = walked();
      const changed = [...files].filter(([path, file]) => before.get(path)?.mtimeMs !== file.mtimeMs || before.get(path)?.bytes !== file.bytes);
      const gone = [...before.keys()].filter((path) => !files.has(path));
      open.files = files;
      if (changed.length + gone.length > 0) {
        tell(okOf(await changeOpenFolder(open.openId, [
          ...changed.map(([relativePath, file]) => ({ relativePath, mtimeMs: file.mtimeMs, content: file.bytes })),
          ...gone.map((relativePath) => ({ relativePath, mtimeMs: 0, content: null })),
        ])));
      }
      return open.revision;
    });

  const folderCommand = async (command: string, args: unknown) => {
    if (command === 'open_vault_start') return start(args);
    if (command === 'open_vault_part_taken') return null;
    if ((args as { openId: number }).openId !== open?.openId) throw 'stale-open';
    if (command === 'open_vault_check') return tellChanges();
    return inTurn(async () => tell(okOf(await resyncOpenFolder(open!.openId))));
  };

  /** A question about the folder held, asked in turn behind every change told before it. */
  const askHeld = (command: string, args: unknown) =>
    inTurn(async () => {
      const answer = await askHeldFolder(command, args as Uint8Array | Record<string, unknown>);
      return answer instanceof Uint8Array ? answer.buffer : answer;
    });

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
      // No reader takes a PDF's text; the program answers one as a file without the words.
      const told = answered && 'ok' in answered && !relativePath.endsWith('.pdf') ? answered : null;
      const hits = told?.ok ? [{ file, ...(told.ok as object) }] : [];
      if (number === newestSourceSearch) progress.onmessage({ read: [file], hits });
      return { hits, unread: told ? [] : [file] };
    }));
    if (number !== newestSourceSearch) throw 'cancelled';
    return { hits: answers.flatMap((answer) => answer.hits), capped: false, unread: answers.flatMap((answer) => answer.unread) };
  };

  return {
    /** Whether `command` is one of the open folder's commands. */
    answers: (command: string) => FOLDER_COMMANDS.has(command) || SEARCHES.has(command) || QUESTIONS.has(command),
    invoke(command: string, args: unknown) {
      if (QUESTIONS.has(command)) return askHeld(command, args);
      return FOLDER_COMMANDS.has(command) ? folderCommand(command, args) : search(command, args);
    },
    /** The watcher's batch: the open's channel hears what changed before this resolves. */
    tellChanges,
    searchSources,
    closeSourceSearch(args: unknown) {
      newestSourceSearch = Math.max(newestSourceSearch, (args as { number: number }).number);
    },
  };
}
