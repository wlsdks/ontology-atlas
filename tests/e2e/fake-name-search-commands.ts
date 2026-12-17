import type { Page } from "@playwright/test";

import { serveNameSearch, type NameSearchAnswer, type NameSearchQuestion } from "../../scripts/design/look/search-program.mjs";
import { SEARCH_LIMIT_MAX, SNAPSHOT_BYTES_MAX, SNAPSHOT_CHANGE_VERSION, type OpenVaultError } from "../../src/shared/lib/open-vault/open-vault-protocol";

/**
 * The open folder's name commands for a faked app runtime: `open_vault_snapshot` and the six of
 * `NAME_SEARCH_COMMANDS`, answered by the app's own Rust code through `site-data serve`
 * (`scripts/design/look/search-program.mjs`). What the app keeps per window is kept here per
 * document, as `src-tauri/src/open_vault/{mod,requests,search}.rs` keeps it: the open and its
 * revision, the newest number of each request kind, and the size limits. A reload forgets them.
 *
 * Another command that asks the same snapshot needs three lines: its name here, its request kind in
 * `kindOf`, and its arm in `src-tauri/crates/site-data/src/serve/mod.rs`.
 */
export const NAME_SEARCH_COMMANDS = [
  "open_vault_search",
  "open_vault_name_filter",
  "open_vault_rank_projects",
  "open_vault_similar_title",
  "open_vault_rank_documents",
  "open_vault_question_desk",
] as const;

/** The app's limits and the first byte of a change; `queryBytes` is `src-tauri/src/open_vault/search.rs`'s, which no TypeScript reads. */
const LIMITS = {
  snapshotBytes: SNAPSHOT_BYTES_MAX,
  rows: SEARCH_LIMIT_MAX,
  queryBytes: 4096,
  changeVersion: SNAPSHOT_CHANGE_VERSION,
};

export interface FakeNameSearch {
  /** Whether this module answers `command`. */
  answers(command: string): boolean;
  /**
   * The command's reply, or a rejection with its code. `wait` runs the ask, so a fake can hold or
   * slow it; the request's number is checked again once it answers.
   */
  invoke(
    command: string,
    args: unknown,
    wait?: (ask: () => Promise<NameSearchAnswer>) => Promise<NameSearchAnswer>,
  ): Promise<unknown>;
  /** Every later name search fails with `code`, as the app's commands fail, until a call with `null`. */
  refuse(code: OpenVaultError | null): void;
}

export interface FakeNameSearchWindow {
  __fakeNameSearch: FakeNameSearch;
}

/** Gives every document of `page` `window.__fakeNameSearch`, for a fake that routes the commands. */
export async function serveFakeNameSearch(page: Page): Promise<void> {
  await serveNameSearch(page);
  await page.addInitScript(installFakeNameSearch, { searches: [...NAME_SEARCH_COMMANDS], limits: LIMITS });
}

/**
 * Answers the name commands of a faked runtime that has none of its own, reading the files a
 * question of the desk carries through the runtime's own `list_vault_directory` and
 * `read_vault_binary_file`, so the fake keeps one copy of its files. Call it after the script that
 * installs the runtime.
 */
export async function answerNameSearchCommands(page: Page): Promise<void> {
  await serveFakeNameSearch(page);
  await page.addInitScript(() => {
    type Invoke = (command: string, args?: unknown, options?: unknown) => Promise<unknown>;
    const host = window as unknown as FakeNameSearchWindow & { __TAURI_INTERNALS__?: { invoke: Invoke } };
    const runtime = host.__TAURI_INTERNALS__;
    // A document the fake left without a runtime has no command to answer.
    if (!runtime) return;
    const invoke = runtime.invoke.bind(runtime);
    const filesUnder = async (rootPath: string, folder: string): Promise<string[]> => {
      const entries = (await invoke("list_vault_directory", { rootPath, relativePath: folder })) as { name: string; kind: string }[];
      const nested = await Promise.all(entries.map((entry) => {
        const at = folder ? `${folder}/${entry.name}` : entry.name;
        return entry.kind === "directory" ? filesUnder(rootPath, at) : Promise.resolve([at]);
      }));
      return nested.flat();
    };
    /** Every file of the folder, as the app would find it on disk: its time and its bytes in base64. */
    const deskFiles = async (rootPath: string) => {
      const files: Record<string, { mtimeMs: number; bytes: string }> = {};
      for (const path of await filesUnder(rootPath, "")) {
        const stamped = (await invoke("read_vault_binary_file", { rootPath, relativePath: path })) as ArrayBuffer;
        const bytes = new Uint8Array(stamped, 8);
        let text = "";
        for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
        files[path] = { mtimeMs: Number(new DataView(stamped).getBigUint64(0, true)), bytes: btoa(text) };
      }
      return files;
    };
    runtime.invoke = async (command, args, options) => {
      if (!host.__fakeNameSearch.answers(command)) return invoke(command, args, options);
      if (command !== "open_vault_question_desk") return host.__fakeNameSearch.invoke(command, args);
      const asked = args as { request: { rootPath: string } };
      return host.__fakeNameSearch.invoke(command, { ...asked, files: await deskFiles(asked.request.rootPath) });
    };
  });
}

/** Runs in the page, so it uses nothing from this module. A command fails with a string, as the bridge delivers it. */
function installFakeNameSearch({ searches, limits }: { searches: string[]; limits: typeof LIMITS }): void {
  interface Stamped {
    stamp: { openId: number; revision: number; request: number };
    query?: string;
    title?: string;
    list?: string;
    limit?: number;
    bodies?: unknown;
    question?: string;
  }
  const SNAPSHOT = "open_vault_snapshot";
  const host = window as unknown as FakeNameSearchWindow & {
    __askNameSearch(question: NameSearchQuestion): Promise<NameSearchAnswer>;
  };
  /** The window's open folder: `snapshot` is the number the program holds its newest revision under. */
  let open: { openId: number; revision: number; snapshot: number; newest: Map<string, number> } | null = null;
  let lastOpenId = 0;
  let refusal: OpenVaultError | null = null;

  const bytesOf = (args: unknown) =>
    ArrayBuffer.isView(args) ? new Uint8Array(args.buffer, args.byteOffset, args.byteLength) : null;
  const base64Of = (bytes: Uint8Array) => {
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(text);
  };
  const tooLong = (text: string) => new TextEncoder().encode(text).length > limits.queryBytes;
  /** `NameFilterList::request_kind`, `RankDocumentsRequest::request_kind` and the desk's: each pair is numbered apart. */
  const kindOf = (command: string, request: Stamped) => {
    if (command === "open_vault_name_filter") return `${command}:${request.list}`;
    if (command === "open_vault_question_desk") return request.question === undefined ? `${command}:read` : command;
    return command === "open_vault_rank_documents" && request.bodies ? `${command}:bodies` : command;
  };

  const acceptSnapshot = async (args: unknown, wait: (ask: () => Promise<NameSearchAnswer>) => Promise<NameSearchAnswer>) => {
    const body = bytesOf(args);
    if (!body || body.length > limits.snapshotBytes) return Promise.reject("snapshot-malformed");
    const isChange = body[0] === limits.changeVersion;
    /** Why a change does not fit what the window holds, asked before it is read and before it is kept. */
    const misfit = () => {
      const head = new DataView(body.buffer, body.byteOffset, body.byteLength);
      if (open?.openId !== head.getUint32(1, true)) return "stale-open";
      return open.revision === head.getUint32(5, true) ? null : "stale-revision";
    };
    if (isChange && body.length < 9) return Promise.reject("snapshot-malformed");
    const early = isChange ? misfit() : null;
    if (early) return Promise.reject(early);
    const base = isChange ? { base: open?.snapshot } : {};
    const answered = await wait(() => host.__askNameSearch({ command: SNAPSHOT, bytes: base64Of(body), ...base }));
    if ("error" in answered) return Promise.reject(answered.error);
    const late = isChange ? misfit() : null;
    if (late) return Promise.reject(late);
    const { snapshot, openId } = answered.ok as { snapshot: number; openId: number };
    if (openId === 0) open = { openId: (lastOpenId += 1), revision: 1, snapshot, newest: new Map() };
    else if (open?.openId !== openId) return Promise.reject("stale-open");
    else {
      open.revision += 1;
      open.snapshot = snapshot;
    }
    return { openId: open.openId, revision: open.revision };
  };

  /** What to ask and which number to hold it to, or the code the app refuses it with unasked. */
  const begin = (command: string, args: unknown) => {
    const { request, files } = args as { request: Stamped; files?: Record<string, { mtimeMs: number; bytes: string }> };
    if (command !== "open_vault_search" && tooLong(request.query ?? request.title ?? request.question ?? "")) return "search-malformed";
    const { openId, revision, request: number } = request.stamp;
    if (open?.openId !== openId) return "stale-open";
    if (open.revision !== revision) return "stale-revision";
    const asked = request.limit !== undefined ? { ...request, limit: Math.min(request.limit, limits.rows) } : request;
    const carried = files === undefined ? {} : { files };
    return { question: { command, snapshot: open.snapshot, request: asked, ...carried }, numbers: open.newest, kind: kindOf(command, request), number };
  };

  host.__fakeNameSearch = {
    answers: (command) => command === SNAPSHOT || searches.includes(command),
    refuse(code) {
      refusal = code;
    },
    async invoke(command, args, wait = (ask) => ask()) {
      if (command === SNAPSHOT) return acceptSnapshot(args, wait);
      const begun = begin(command, args);
      if (typeof begun === "string") return Promise.reject(begun);
      const { question, numbers, kind, number } = begun;
      if (number <= (numbers.get(kind) ?? 0)) return Promise.reject("cancelled");
      numbers.set(kind, number);
      const answered = await wait(() =>
        refusal === null ? host.__askNameSearch(question) : Promise.resolve<NameSearchAnswer>({ error: refusal }),
      );
      // A newer number of the kind, or another open, outdates the request while it waits.
      const isOutdated = numbers.get(kind) !== number || numbers !== open?.newest;
      if (isOutdated) return Promise.reject("cancelled");
      if ("error" in answered) return Promise.reject(answered.error);
      if (command !== "open_vault_name_filter") return answered.ok;
      return Uint8Array.from(atob(String(answered.ok)), (character) => character.charCodeAt(0)).buffer;
    },
  };
}
