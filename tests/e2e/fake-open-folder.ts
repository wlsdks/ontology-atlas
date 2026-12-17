import type { Page } from "@playwright/test";

import { serveOpenFolder, type FolderAnswer } from "../../scripts/design/look/open-folder-program.mjs";
import type { FolderMessage } from "../../src/shared/lib/open-vault/open-vault-protocol";

/**
 * `open_vault_start` and `open_vault_resync` for a faked app runtime, and the watcher's batches,
 * answered by the app's own Rust code through `site-data serve`
 * (`scripts/design/look/open-folder-program.mjs`). What the app keeps per window is kept here per
 * document, as `src-tauri/src/open_vault/session.rs` keeps it: the open the window holds, whose
 * channel hears its messages. A reload forgets it. Nothing here makes a row.
 */
export const OPEN_FOLDER_COMMANDS = ["open_vault_start", "open_vault_resync"] as const;

/** A file of the faked folder: its time and its text or bytes, or `null` once it is deleted. */
export interface FakeFolderFile {
  mtimeMs: number;
  content: string | number[] | null;
}

export interface FakeOpenFolder {
  answers(command: string): boolean;
  /** `filesOf` gives every file of the folder the page asks to open, by path under it. */
  invoke(command: string, args: unknown, filesOf: (rootPath: string) => Promise<Record<string, FakeFolderFile>>): Promise<unknown>;
  /** What the faked watcher saw: each path with its file now. The open's channel hears the change. */
  saved(files: Record<string, FakeFolderFile>): Promise<void>;
}

export interface FakeOpenFolderWindow {
  __fakeOpenFolder: FakeOpenFolder;
}

/** Gives every document of `page` `window.__fakeOpenFolder`, for a fake that routes the commands. */
export async function serveFakeOpenFolder(page: Page): Promise<void> {
  await serveOpenFolder(page);
  await page.addInitScript(installFakeOpenFolder, { commands: [...OPEN_FOLDER_COMMANDS] });
}

/** Runs in the page, so it uses nothing from this module. A command fails with a string, as the bridge delivers it. */
function installFakeOpenFolder({ commands }: { commands: string[] }): void {
  interface SentFile {
    relativePath: string;
    mtimeMs: number;
    bytes: string | null;
  }
  const host = window as unknown as FakeOpenFolderWindow & {
    __askOpenFolder(question: Record<string, unknown>): Promise<FolderAnswer>;
    /** `fake-name-search-commands.ts`, when the fake routes the name commands too. */
    __fakeNameSearch?: { held(openId: number, revision: number, snapshot: number): void };
  };
  /** The window's open: the program's number for it and the channel that hears it. */
  let open: { openId: number; channel: { onmessage(message: FolderMessage): void } } | null = null;
  /** Every call of one open runs in turn, as the app's read pool runs them. */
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
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
  const tell = (answered: FolderAnswer, heard: NonNullable<typeof open>) => {
    if ("error" in answered) return Promise.reject(answered.error);
    // A window that opened another folder since hears nothing more of this one.
    if (open !== heard) return undefined;
    const { messages, snapshot } = answered.ok;
    // Rust hands a revision's names to the searches before the message that moves the page to it.
    const revision = Math.max(0, ...messages.map((message) => message.revision));
    if (snapshot !== undefined) host.__fakeNameSearch?.held(heard.openId, revision, snapshot);
    for (const message of messages) heard.channel.onmessage(message as unknown as FolderMessage);
    return undefined;
  };

  host.__fakeOpenFolder = {
    answers: (command) => commands.includes(command),
    async invoke(command, args, filesOf) {
      if (command === "open_vault_start") {
        const { rootPath, messages } = args as { rootPath: string; messages: NonNullable<typeof open>["channel"] };
        const files = sent(await filesOf(rootPath).catch(() => Promise.reject("vault-root-not-granted")));
        return inTurn(async () => {
          const answered = await host.__askOpenFolder({ command, files });
          if ("error" in answered) return Promise.reject(answered.error);
          open = { openId: answered.ok.openId, channel: messages };
          await tell(answered, open);
          return { openId: open.openId, revision: 1 };
        });
      }
      const { openId } = args as { openId: number };
      if (open?.openId !== openId) return Promise.reject("stale-open");
      const heard = open;
      return inTurn(async () => tell(await host.__askOpenFolder({ command, openId }), heard));
    },
    saved(files) {
      const heard = open;
      if (!heard) return Promise.resolve();
      return inTurn(async () =>
        tell(await host.__askOpenFolder({ command: "open_vault_changed", openId: heard.openId, files: sent(files) }), heard),
      );
    },
  };
}
