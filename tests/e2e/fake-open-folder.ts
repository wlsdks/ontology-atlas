import type { Page } from "@playwright/test";

import { HELD_FOLDER_QUESTIONS, serveOpenFolder, type FolderAnswer } from "../../scripts/design/look/open-folder-program.mjs";
import { TEXT_COMMANDS } from "../../scripts/design/look/source-text-program.mjs";
import type { FolderMessage } from "../../src/shared/lib/open-vault/open-vault-protocol";

/**
 * `open_vault_start`, `open_vault_resync`, `open_vault_check` and every question about the folder
 * held, for a faked app runtime, and the watcher's batches, answered by the app's own Rust code through `site-data serve`
 * (`scripts/design/look/open-folder-program.mjs`). What the app keeps per window is kept here per
 * document, as `src-tauri/crates/vault-screens/src/open_vault/session.rs` keeps it: the open the window holds, whose
 * channel hears its messages. A reload forgets it. Nothing here makes a row.
 */
export const OPEN_FOLDER_COMMANDS = ["open_vault_start", "open_vault_resync", "open_vault_check", ...HELD_FOLDER_QUESTIONS];

/** Commands that need no open: those about a text the screen holds, and those that read the folder they name. */
const UNOPENED_COMMANDS = [...TEXT_COMMANDS, "read_listed_folder", "read_picked_folder", "read_project_outline", "vault_edit_check_text"];

/** A file of the faked folder: its time and its text or bytes, or `null` once it is deleted. */
export interface FakeFolderFile {
  mtimeMs: number;
  content: string | number[] | null;
}

export interface FakeOpenFolder {
  answers(command: string): boolean;
  /** Whether a command needs no open folder: a text the screen holds, or a folder it names by path. */
  answersUnopened(command: string): boolean;
  /**
   * `filesOf` gives every file of the folder the page asks to open, by path under it; files the page
   * sends whole (`files`, the bundled example) are opened as sent. `unread`, when
   * given, names the paths the open reads last: it shows the rest read, then waits for the promise
   * `unread` returns before the folder arrives.
   */
  invoke(
    command: string,
    args: unknown,
    filesOf: (rootPath: string) => Promise<Record<string, FakeFolderFile>>,
    unread?: (paths: string[]) => Promise<void> | null,
  ): Promise<unknown>;
  /**
   * What the faked watcher saw: each path with its file now. The open's channel hears the change,
   * which names the notes as the app's own saves when `own`, as an editor command tells it.
   */
  saved(files: Record<string, FakeFolderFile>, own?: boolean): Promise<void>;
}

export interface FakeOpenFolderWindow {
  __fakeOpenFolder: FakeOpenFolder;
}

/** Gives every document of `page` `window.__fakeOpenFolder`, for a fake that routes the commands. */
export async function serveFakeOpenFolder(page: Page): Promise<void> {
  await serveOpenFolder(page);
  await page.addInitScript(installFakeOpenFolder, { commands: OPEN_FOLDER_COMMANDS, questions: HELD_FOLDER_QUESTIONS, unopened: UNOPENED_COMMANDS });
}

/** Runs in the page, so it uses nothing from this module. A command fails with a string, as the bridge delivers it. */
function installFakeOpenFolder({ commands, questions, unopened }: { commands: string[]; questions: string[]; unopened: string[] }): void {
  interface SentFile {
    relativePath: string;
    mtimeMs: number;
    bytes: string | null;
  }
  const host = window as unknown as FakeOpenFolderWindow & {
    __askOpenFolder(question: string): Promise<string>;
    /** `fake-name-search-commands.ts`, when the fake routes the name commands too. */
    __fakeLayoutCommand?: { layOut(args: unknown): Promise<ArrayBuffer> };
    __fakeNameSearch?: { held(openId: number, revision: number, snapshot: number): void };
  };
  /**
   * The window's open: the program's number for it, the channel that hears it, and how far the
   * program's revisions run ahead of the page's (an open read in two steps took one more). `files`
   * are the ones it was handed last, which a check compares the folder with.
   */
  let open: {
    openId: number;
    channel: { onmessage(message: FolderMessage): void };
    shift: number;
    revision: number;
    files: Record<string, FakeFolderFile>;
    filesOfFolder: (() => Promise<Record<string, FakeFolderFile>>) | null;
  } | null = null;
  /** The calls that move an open run in turn, each told before the next. */
  let queue: Promise<unknown> = Promise.resolve();

  const base64Of = (content: string | number[]) => {
    const bytes = typeof content === "string" ? new TextEncoder().encode(content) : Uint8Array.from(content);
    let binary = "";
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(binary);
  };
  const sent = (files: Record<string, FakeFolderFile>): SentFile[] =>
    Object.entries(files).map(([relativePath, file]) => ({
      relativePath,
      mtimeMs: file.mtimeMs,
      bytes: file.content === null ? null : base64Of(file.content),
    }));
  const ask = async (question: Record<string, unknown>) => JSON.parse(await host.__askOpenFolder(JSON.stringify(question))) as FolderAnswer;
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
  /** A channel delivers each message in its own task, so the page draws what one shows before the next. */
  const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  type Message = { openId: number; revision: number; type: string; read?: number };
  const ok = (answered: FolderAnswer) => ("error" in answered ? Promise.reject(answered.error) : Promise.resolve(answered.ok));
  /** Delivers `messages` under the page's revisions; `snapshot` numbers the names of the newest one. */
  const tell = async (heard: NonNullable<typeof open>, messages: readonly Message[], snapshot?: number) => {
    const shifted = messages.map((message) => ({ ...message, revision: message.revision - heard.shift }));
    // Rust hands a revision's names to the searches before the message that moves the page to it.
    const revision = Math.max(0, ...shifted.map((message) => message.revision));
    if (snapshot !== undefined) host.__fakeNameSearch?.held(heard.openId, revision, snapshot);
    heard.revision = Math.max(heard.revision, revision);
    for (const message of shifted) {
      // A window that opened another folder since hears nothing more of this one.
      if (open !== heard) return;
      heard.channel.onmessage(message as unknown as FolderMessage);
      await nextTask();
    }
  };
  /**
   * The app's reader sends what it has read as it reads, once it has read enough; the program reads
   * all at once. So the files read first open the folder, and the rest arrive as its change, told as
   * the open's last rows under its first revision.
   */
  const tellInTwoReads = async (
    heard: NonNullable<typeof open>,
    firstMessages: readonly Message[],
    rest: Promise<void>,
    restFiles: Record<string, FakeFolderFile>,
    total: number,
  ) => {
    const progress = (message: Message, read: number) => ({ ...message, type: "progress", read, total }) as Message;
    const first = firstMessages.filter((message) => message.type !== "ready");
    await tell(heard, first.map((message) => (message.type === "progress" ? progress(message, message.read ?? 0) : message)));
    await rest;
    if (open !== heard) return;
    const after = await ok(await ask({ command: "open_vault_changed", openId: heard.openId, files: sent(restFiles) }));
    heard.shift = Math.max(...after.messages.map((message) => message.revision)) - 1;
    const anyFirst = { ...first[0]!, revision: 1 + heard.shift };
    const rows = after.messages.map((message) => (message.type === "changed" ? ({ ...message, type: "rows" } as Message) : message));
    await tell(heard, [progress(anyFirst, total), ...rows, { ...anyFirst, type: "ready" } as Message], after.snapshot);
  };

  const isSameFile = (a: FakeFolderFile | undefined, b: FakeFolderFile) =>
    a !== undefined && a.mtimeMs === b.mtimeMs && JSON.stringify(a.content) === JSON.stringify(b.content);
  const change = async (heard: NonNullable<typeof open>, files: Record<string, FakeFolderFile>, own: boolean) => {
    const answered = await ok(
      await ask({ command: "open_vault_changed", openId: heard.openId, files: sent(files), own }),
    );
    for (const [path, file] of Object.entries(files)) {
      if (file.content === null) delete heard.files[path];
      else heard.files[path] = file;
    }
    await tell(heard, answered.messages, answered.snapshot);
  };

  host.__fakeOpenFolder = {
    answers: (command) => commands.includes(command) || unopened.includes(command),
    answersUnopened: (command) => unopened.includes(command),
    async invoke(command, args, filesOf, unread) {
      if (unopened.includes(command)) {
        const asked = args as { rootPath?: string };
        const line: Record<string, unknown> = { ...asked, command };
        if (command === "read_listed_folder" || command === "read_picked_folder" || command === "read_project_outline") line.files = sent(await filesOf(asked.rootPath!));
        if (command === "vault_edit_check_text") {
          line.uid = crypto.randomUUID();
          const notes = Object.entries(await filesOf(asked.rootPath!)).filter(([path]) => path.endsWith(".md"));
          line.files = Object.fromEntries(
            notes.map(([path, { content }]) => [path, Array.isArray(content) ? new TextDecoder().decode(Uint8Array.from(content)) : content]),
          );
        }
        return ok(await ask(line));
      }
      if (command === "open_vault_start" && (args as { files?: SentFile[] }).files) {
        // Files sent whole, with no folder (the bundled example): read as Rust reads them.
        const { files, messages } = args as { files: SentFile[]; messages: NonNullable<typeof open>["channel"] };
        return inTurn(async () => {
          const opened = await ok(await ask({ command, files }));
          open = { openId: opened.openId, channel: messages, shift: 0, revision: 1, files: {}, filesOfFolder: null };
          await tell(open, opened.messages, opened.snapshot);
          return { openId: opened.openId, revision: 1 };
        });
      }
      if (command === "open_vault_start") {
        const { rootPath, messages } = args as { rootPath: string; messages: NonNullable<typeof open>["channel"] };
        const folder = await filesOf(rootPath).catch(() => Promise.reject("vault-root-not-granted"));
        const paths = Object.keys(folder);
        const rest = unread?.(paths) ?? null;
        const unreadPaths = new Set(rest ? paths.filter((path) => unread?.([path])) : []);
        const pick = (isUnread: boolean) =>
          Object.fromEntries(Object.entries(folder).filter(([path]) => unreadPaths.has(path) === isUnread));
        return inTurn(async () => {
          const opened = await ok(await ask({ command, files: sent(rest ? pick(false) : folder) }));
          open = {
            openId: opened.openId,
            channel: messages,
            shift: 0,
            revision: 1,
            files: { ...folder },
            filesOfFolder: () => filesOf(rootPath),
          };
          if (rest) await tellInTwoReads(open, opened.messages, rest, pick(true), paths.length);
          else await tell(open, opened.messages, opened.snapshot);
          return { openId: opened.openId, revision: 1 };
        });
      }
      // The page sends a layout as raw bytes: the layout command reads them and asks back here with `at`.
      if (command === "open_vault_layout" && ArrayBuffer.isView(args)) return host.__fakeLayoutCommand!.layOut(args);
      if (questions.includes(command)) {
        // Not in this page's turn: the program takes questions and changes in the order they are asked
        // and answers each when it is ready, as the app does, whatever the page is drawing meanwhile.
        const { at } = args as { at: { openId: number; revision: number } };
        if (open?.openId !== at.openId) return Promise.reject("stale-open");
        return ok(await ask({ ...(args as object), command, at: { ...at, revision: at.revision + open.shift } }));
      }
      const { openId } = args as { openId: number };
      if (open?.openId !== openId) return Promise.reject("stale-open");
      const heard = open;
      if (command === "open_vault_check") {
        return inTurn(async () => {
          // A folder out of reach for now is left as held.
          const now = await heard.filesOfFolder?.().catch(() => null);
          if (now) {
            const moved: Record<string, FakeFolderFile> = {};
            for (const [path, file] of Object.entries(now)) if (!isSameFile(heard.files[path], file)) moved[path] = file;
            for (const path of Object.keys(heard.files)) if (!(path in now)) moved[path] = { mtimeMs: 0, content: null };
            if (Object.keys(moved).length > 0) await change(heard, moved, false);
          }
          return heard.revision;
        });
      }
      return inTurn(async () => {
        const answered = await ok(await ask({ command, openId }));
        await tell(heard, answered.messages, answered.snapshot);
      });
    },
    saved(files, own = false) {
      const heard = open;
      if (!heard) return Promise.resolve();
      return inTurn(() => change(heard, files, own));
    },
  };
}

/**
 * For a fake that answers the folder's file commands (`list_vault_directory`,
 * `read_vault_binary_file` or `read_vault_text_file`) but not the open: `open_vault_start`,
 * `open_vault_resync` and `open_vault_check` read the folder through the fake's own answers and
 * hand it to the app's Rust code; those reads carry `readByRust`, for a fake that records what the
 * page asks. A change the fake's `vault-changed` reports as a rescan is found
 * by the check the page then asks for.
 */
export async function serveOpenFolderFromReads(page: Page): Promise<void> {
  await serveFakeOpenFolder(page);
  await page.addInitScript(wrapOpenAroundReads);
}

/** Runs in the page: wraps whichever `__TAURI_INTERNALS__` the fake sets, before or after this runs. */
function wrapOpenAroundReads(): void {
  type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  type Internals = { invoke: Invoke; __openFromReads?: true };
  const host = window as unknown as FakeOpenFolderWindow & { __TAURI_INTERNALS__?: Internals };

  const wrap = (internals: Internals | undefined) => {
    if (!internals || internals.__openFromReads) return;
    internals.__openFromReads = true;
    const inner = internals.invoke.bind(internals);
    const walk = async (rootPath: string, relativePath: string): Promise<string[]> => {
      const entries = (await inner("list_vault_directory", { rootPath, relativePath, readByRust: true }).catch(() => [])) as Array<{ name: string; kind: string }>;
      const found = await Promise.all(
        (Array.isArray(entries) ? entries : [])
          .filter((entry) => !entry.name.startsWith(".") && entry.name !== "node_modules")
          .map((entry) => {
            const path = relativePath ? `${relativePath}/${entry.name}` : entry.name;
            return entry.kind === "directory" ? walk(rootPath, path) : Promise.resolve([path]);
          }),
      );
      return found.flat();
    };
    const filesOf = async (rootPath: string): Promise<Record<string, FakeFolderFile>> => {
      const files: Record<string, FakeFolderFile> = {};
      await Promise.all(
        (await walk(rootPath, "")).map(async (path) => {
          // The binary read's shape: the modified time as a little-endian u64, then the file.
          const stamped = await inner("read_vault_binary_file", { rootPath, relativePath: path, readByRust: true }).catch(() => null);
          if (stamped instanceof ArrayBuffer && stamped.byteLength >= 8) {
            const mtimeMs = Number(new DataView(stamped).getBigUint64(0, true));
            files[path] = { mtimeMs, content: [...new Uint8Array(stamped, 8)] };
            return;
          }
          const file = (await inner("read_vault_text_file", { rootPath, relativePath: path, readByRust: true }).catch(() => null)) as
            | { text: string; lastModified?: number }
            | null;
          if (file && typeof file.text === "string") files[path] = { mtimeMs: file.lastModified ?? 0, content: file.text };
        }),
      );
      return files;
    };
    const fakeInvoke = internals.invoke;
    internals.invoke = (command, args = {}) =>
      host.__fakeOpenFolder.answers(command) ? host.__fakeOpenFolder.invoke(command, args, filesOf) : fakeInvoke.call(internals, command, args);
  };

  let current = host.__TAURI_INTERNALS__;
  wrap(current);
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    configurable: true,
    get: () => current,
    set: (next: Internals) => {
      current = next;
      wrap(next);
    },
  });
}
