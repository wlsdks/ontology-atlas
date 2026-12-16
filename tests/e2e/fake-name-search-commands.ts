import type { Page } from "@playwright/test";

import { serveNameSearch, type NameSearchAnswer, type NameSearchQuestion } from "../../scripts/design/look/search-program.mjs";
import { SEARCH_LIMIT_MAX, SNAPSHOT_BYTES_MAX, type OpenVaultError } from "../../src/shared/lib/open-vault/open-vault-protocol";

/**
 * The open folder's name commands for a faked app runtime: `open_vault_snapshot` and the four of
 * `NAME_SEARCH_COMMANDS`, answered by the app's own Rust code through `site-data serve`
 * (`scripts/design/look/search-program.mjs`). What the app keeps per window is kept here per
 * document, as `src-tauri/src/open_vault/{mod,requests,search}.rs` keeps it: the open and its
 * revision, the newest number of each request kind, and the size limits. A reload forgets them.
 *
 * Another command that asks the same snapshot needs three lines: its name here, its request kind in
 * `kindOf`, and its arm in `src-tauri/crates/site-data/src/serve.rs`.
 */
export const NAME_SEARCH_COMMANDS = [
  "open_vault_search",
  "open_vault_name_filter",
  "open_vault_rank_projects",
  "open_vault_similar_title",
] as const;

/** The app's limits; the last three are `src-tauri/src/open_vault/search.rs`'s, which no TypeScript reads. */
const LIMITS = {
  snapshotBytes: SNAPSHOT_BYTES_MAX,
  rows: SEARCH_LIMIT_MAX,
  queryBytes: 4096,
  projectCards: 2000,
  projectRequestBytes: 1024 * 1024,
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

/** Runs in the page, so it uses nothing from this module. A command fails with a string, as the bridge delivers it. */
function installFakeNameSearch({ searches, limits }: { searches: string[]; limits: typeof LIMITS }): void {
  interface Stamped {
    stamp: { openId: number; revision: number; request: number };
    query?: string;
    title?: string;
    list?: string;
    limit?: number;
  }
  const SNAPSHOT = "open_vault_snapshot";
  const host = window as unknown as FakeNameSearchWindow & {
    __askNameSearch(question: NameSearchQuestion): Promise<NameSearchAnswer>;
  };
  /** The window's open folder: `snapshot` is the number the program holds its newest revision under. */
  let open: { openId: number; revision: number; snapshot: number; newest: Map<string, number> } | null = null;
  let lastOpenId = 0;
  /** Project rankings carry their own cards, so they are numbered per window, not per open. */
  const newestOfWindow = new Map<string, number>();
  let refusal: OpenVaultError | null = null;

  const bytesOf = (args: unknown) =>
    ArrayBuffer.isView(args) ? new Uint8Array(args.buffer, args.byteOffset, args.byteLength) : null;
  const base64Of = (bytes: Uint8Array) => {
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(text);
  };
  const tooLong = (text: string) => new TextEncoder().encode(text).length > limits.queryBytes;
  /** `NameFilterList::request_kind`: the two tree filters are numbered apart. */
  const kindOf = (command: string, request: Stamped) => (command === "open_vault_name_filter" ? `${command}:${request.list}` : command);

  const acceptSnapshot = async (args: unknown, wait: (ask: () => Promise<NameSearchAnswer>) => Promise<NameSearchAnswer>) => {
    const body = bytesOf(args);
    if (!body || body.length > limits.snapshotBytes) return Promise.reject("snapshot-malformed");
    const answered = await wait(() => host.__askNameSearch({ command: SNAPSHOT, bytes: base64Of(body) }));
    if ("error" in answered) return Promise.reject(answered.error);
    const { snapshot, openId } = answered.ok as { snapshot: number; openId: number };
    if (openId === 0) open = { openId: (lastOpenId += 1), revision: 1, snapshot, newest: new Map() };
    else if (open?.openId !== openId) return Promise.reject("stale-open");
    else {
      open.revision += 1;
      open.snapshot = snapshot;
    }
    return { openId: open.openId, revision: open.revision };
  };

  /** The request of a ranking body, or `null` for one the app refuses before it numbers it. */
  const readRanking = (args: unknown): { request: number } | null => {
    const body = bytesOf(args);
    if (!body || body.length > limits.projectRequestBytes) return null;
    try {
      const request = JSON.parse(new TextDecoder().decode(body)) as { request?: unknown; projects?: unknown };
      const isRanking = Number.isInteger(request.request) && Array.isArray(request.projects) && request.projects.length <= limits.projectCards;
      return isRanking ? (request as { request: number }) : null;
    } catch {
      return null;
    }
  };

  /** What to ask and which number to hold it to, or the code the app refuses it with unasked. */
  const begin = (command: string, args: unknown) => {
    if (command === "open_vault_rank_projects") {
      const request = readRanking(args);
      if (!request) return "search-malformed";
      return { question: { command, request }, numbers: newestOfWindow, kind: command, number: request.request };
    }
    const { request } = args as { request: Stamped };
    if (command !== "open_vault_search" && tooLong(request.query ?? request.title ?? "")) return "search-malformed";
    const { openId, revision, request: number } = request.stamp;
    if (open?.openId !== openId) return "stale-open";
    if (open.revision !== revision) return "stale-revision";
    const asked = command === "open_vault_search" ? { ...request, limit: Math.min(request.limit ?? 0, limits.rows) } : request;
    return { question: { command, snapshot: open.snapshot, request: asked }, numbers: open.newest, kind: kindOf(command, request), number };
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
      const isOutdated = numbers.get(kind) !== number || (numbers !== newestOfWindow && numbers !== open?.newest);
      if (isOutdated) return Promise.reject("cancelled");
      if ("error" in answered) return Promise.reject(answered.error);
      if (command !== "open_vault_name_filter") return answered.ok;
      return Uint8Array.from(atob(String(answered.ok)), (character) => character.charCodeAt(0)).buffer;
    },
  };
}
