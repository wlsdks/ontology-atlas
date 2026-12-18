import { answerSourceText } from "../../answer-source-text";
import { answerFlatLayouts } from "../../fake-layout-command";
import { serveOpenFolderFromReads } from "../../fake-open-folder";
import { compileTurnFiles, installCompileTurnPlayer } from "../../../helpers/compile-turn-player";
import type { Page } from "@playwright/test";

/**
 * A small installed-shell protocol harness for the local Compile route.
 *
 * The page still renders the production Library and reaches the folder through the
 * Tauri directory handle. Only the native commands are deterministic here; the Compile turn itself
 * is the one the app gave over this same folder (`tests/helpers/compile-turn-player.ts`).
 */

export const LOCAL_COMPILE_VAULT_ROOT = "/Users/probe/Ontology Atlas/local-context";
export const LOCAL_COMPILE_SOURCE_PATH = "sources/records.md";
export const LOCAL_COMPILE_WIKI_PATH = "wiki/records.md";
export const LOCAL_COMPILE_NOTE = "HC-CEDAR-483";
export const LOCAL_COMPILE_ENDPOINT = {
  baseUrl: "http://127.0.0.1:11434/v1",
  model: "probe-model",
} as const;

const INITIAL_FILES = compileTurnFiles("records");

export const LOCAL_COMPILE_SOURCE = INITIAL_FILES[LOCAL_COMPILE_SOURCE_PATH]!;
export const LOCAL_COMPILE_EXISTING_WIKI = INITIAL_FILES[LOCAL_COMPILE_WIKI_PATH]!;

export const LOCAL_COMPILE_CORRECTION = `${LOCAL_COMPILE_EXISTING_WIKI}
Human correction made while the consent card was open.
`;

export const LOCAL_COMPILE_RETAINED_PATH = 'wiki/answers/saved-question.md';
export const LOCAL_COMPILE_RETAINED = INITIAL_FILES[LOCAL_COMPILE_RETAINED_PATH]!;

type JsonRecord = Record<string, unknown>;
type EventCallback = (event: { event: string; payload: unknown }) => void;

interface HarnessWindow extends Window {
  isTauri?: boolean;
  __TAURI_INTERNALS__?: {
    transformCallback(callback: EventCallback): number;
    invoke(command: string, args?: JsonRecord): Promise<unknown>;
  };
  __TAURI_EVENT_PLUGIN_INTERNALS__: {
    unregisterListener(event: string, id: number): void;
  };
  __atlasLocalCompileHarness?: {
    snapshot(): LocalCompileHarnessSnapshot;
    mutateExisting(path: string, text: string, sameTimestamp: boolean): void;
  };
}

export interface LocalCompileHarnessCall {
  method: string;
  params?: unknown;
}

export interface LocalCompileHarnessWrite {
  relativePath: string;
  content: string;
  mtime: number;
}

export interface LocalCompileHarnessSnapshot {
  files: Record<string, string>;
  mtimes: Record<string, number>;
  writes: LocalCompileHarnessWrite[];
  calls: LocalCompileHarnessCall[];
}

export interface LocalCompileHarness {
  snapshot(page: Page): Promise<LocalCompileHarnessSnapshot>;
  mutateExisting(page: Page, text: string, sameTimestamp?: boolean): Promise<void>;
}

/** Install a Tauri directory and the app's recorded Compile turn for one browser context. */
export async function installLocalCompileHarness(
  page: Page,
  options: { files?: Record<string, string>; extraFiles?: Record<string, string>; detectedRuntime?: 'claude-acp' | 'codex-acp' } = {},
): Promise<LocalCompileHarness> {
  await page.addInitScript(
    ({ initialFiles, rootPath, endpoint, detectedRuntime }) => {
      const fixtureWindow = window as unknown as HarnessWindow;
      const files: Record<string, string> = { ...initialFiles };
      const mtimes: Record<string, number> = {};
      const directories = new Set([".", ".ontology-atlas", "sources", "wiki"]);
      const calls: LocalCompileHarnessCall[] = [];
      const writes: LocalCompileHarnessWrite[] = [];
      const callbacks = new Map<number, EventCallback>();
      const listeners = new Map<string, Set<number>>();
      const encoder = new TextEncoder();
      const initialMtime = 1_757_000_000_000;
      let nextMtime = initialMtime;
      let callbackId = 1;

      for (const path of Object.keys(files)) mtimes[path] = initialMtime;

      // This is the source-defined preference key used by readLocalEndpoint().
      window.localStorage.setItem("ontology-atlas:local-endpoint", JSON.stringify(endpoint));
      // Keep the person's local choice even when another installed runtime is available.
      window.localStorage.setItem("ontology-atlas:compile-brain", 'local');

      const listDirectory = (relative: string) => {
        const prefix = relative ? `${relative}/` : "";
        const seen = new Map<string, "file" | "directory">();
        for (const path of Object.keys(files)) {
          if (!path.startsWith(prefix)) continue;
          const rest = path.slice(prefix.length);
          if (!rest) continue;
          const slash = rest.indexOf("/");
          if (slash < 0) seen.set(rest, "file");
          else seen.set(rest.slice(0, slash), "directory");
        }
        return [...seen].map(([name, kind]) => ({ name, kind }));
      };

      const relative = (value: unknown) => {
        if (typeof value !== "string") return "";
        if (value === rootPath) return "";
        return value.startsWith(`${rootPath}/`) ? value.slice(rootPath.length + 1) : value;
      };

      const fingerprint = () => ({
        entries: Object.entries(files)
          .filter(([path]) => path.endsWith(".md") || path.startsWith("sources/"))
          .map(([relativePath, text]) => ({
            relativePath,
            lastModified: mtimes[relativePath] ?? nextMtime,
            size: encoder.encode(text).length,
          })),
        truncated: false,
        prunedDirs: [],
      });

      const digest = async (text: string): Promise<string> => {
        const hash = await crypto.subtle.digest("SHA-256", encoder.encode(text));
        return [...new Uint8Array(hash)]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");
      };

      const emit = (event: string, payload: unknown) => {
        for (const id of listeners.get(event) ?? []) {
          callbacks.get(id)?.({ event, payload });
        }
      };

      const write = (path: string, content: string) => {
        nextMtime += 1;
        files[path] = content;
        mtimes[path] = nextMtime;
        writes.push({ relativePath: path, content, mtime: nextMtime });
        emit("vault-changed", {});
      };

      const invoke = (command: string, args: JsonRecord = {}): Promise<unknown> => {
        calls.push({ method: command, params: args });
        try {
          if (command === "plugin:event|listen") {
            const id = Number(args.handler);
            const event = String(args.event);
            if (!callbacks.has(id)) throw new Error(`Missing callback ${id}`);
            const eventListeners = listeners.get(event) ?? new Set<number>();
            eventListeners.add(id);
            listeners.set(event, eventListeners);
            return Promise.resolve(id);
          }
          if (command === "plugin:event|unlisten") {
            const event = String(args.event);
            listeners.get(event)?.delete(Number(args.eventId));
            return Promise.resolve();
          }
          if (command === "pick_vault_directory") return Promise.resolve(rootPath);
          if (command === "list_vault_directory") {
            return Promise.resolve(listDirectory(relative(args.relativePath)));
          }
          if (command === "vault_path_exists") {
            const path = relative(args.relativePath);
            if (args.kind === "directory") {
              return Promise.resolve(
                path === "" ||
                  directories.has(path) ||
                  Object.keys(files).some((file) => file.startsWith(`${path}/`)),
              );
            }
            return Promise.resolve(path in files);
          }
          if (command === "read_vault_text_file") {
            const path = relative(args.relativePath);
            if (!(path in files)) return Promise.reject(new Error(`missing ${path}`));
            return Promise.resolve({ text: files[path], lastModified: mtimes[path] ?? nextMtime });
          }
          if (command === "read_vault_binary_file") {
            const path = relative(args.relativePath);
            if (!(path in files)) return Promise.reject(new Error(`missing ${path}`));
            const body = encoder.encode(files[path]!);
            const stamped = new Uint8Array(8 + body.length);
            new DataView(stamped.buffer).setBigUint64(0, BigInt(mtimes[path] ?? nextMtime), true);
            stamped.set(body, 8);
            return Promise.resolve(stamped.buffer);
          }
          if (command === "vault_fingerprint") return Promise.resolve(fingerprint());
          if (command === "hash_vault_files") {
            const paths = Array.isArray(args.relativePaths) ? args.relativePaths : [];
            return Promise.all(
              paths.map(async (path) => ({
                relativePath: String(path),
                sha256: files[String(path)] === undefined ? null : await digest(files[String(path)]!),
              })),
            );
          }
          if (command === "write_vault_text_file") {
            write(relative(args.relativePath), String(args.content ?? ""));
            return Promise.resolve(null);
          }
          if (command === "create_vault_text_file") {
            const path = relative(args.relativePath);
            if (path in files) return Promise.resolve(false);
            write(path, String(args.content ?? ""));
            return Promise.resolve(true);
          }
          if (command === "ensure_vault_directory") {
            directories.add(relative(args.relativePath));
            return Promise.resolve(null);
          }
          if (command === "remove_vault_entry") {
            const path = relative(args.relativePath);
            delete files[path];
            delete mtimes[path];
            emit("vault-changed", {});
            return Promise.resolve(null);
          }
          if (command === "start_vault_watch") return Promise.resolve(null);
          if (command === "log_webview_error") return Promise.resolve(null);
          if (command === "summary_freshness") return Promise.resolve({ checked: false, verdicts: [], unavailable: [] });
          if (command === "secret_status") {
            return Promise.resolve({ provider: args.provider, stored: false, last4: null });
          }
          if (command === "discover_source_candidates") {
            return Promise.resolve({ candidates: [], truncated: false, unreadableRoots: [], walkedRoots: [] });
          }
          if (command === "discover_mcp_connectors") {
            return Promise.resolve({ servers: [], problems: [] });
          }
          if (command === "mcp_bundled_server") {
            return Promise.resolve(detectedRuntime
              ? { path: '/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp', available: true, reason: null }
              : { path: null, available: false, reason: "local fixture" });
          }
          if (command === "acp_prepare_adapter") return Promise.resolve("ready");
          if (command === "acp_detect_runtimes") return Promise.resolve(detectedRuntime ? [{
            id: detectedRuntime, label: detectedRuntime === 'codex-acp' ? 'Codex' : 'Claude Agent',
            state: 'ready', verified: true, isolated: true, launchKind: 'npx',
            cliPath: detectedRuntime === 'codex-acp' ? '/opt/homebrew/bin/codex' : '/opt/homebrew/bin/claude',
            adapterPackage: detectedRuntime === 'codex-acp' ? '@agentclientprotocol/codex-acp@1.10.0' : '@agentclientprotocol/claude-agent-acp@0.75.1',
          }] : []);
          if (command === "acp_start") return Promise.reject(new Error("ACP is disabled in local fixture"));
          if (command === "acp_stop" || command === "acp_send") return Promise.resolve(null);
          return Promise.reject(new Error(`No local Compile stub for ${command}`));
        } catch (error) {
          return Promise.reject(error);
        }
      };

      fixtureWindow.isTauri = true;
      fixtureWindow.__TAURI_INTERNALS__ = {
        transformCallback: (callback: EventCallback) => {
          const id = callbackId++;
          callbacks.set(id, callback);
          return id;
        },
        invoke,
      };
      fixtureWindow.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
        unregisterListener: (event: string, id: number) => {
          listeners.get(event)?.delete(id);
          callbacks.delete(id);
        },
      };
      fixtureWindow.__atlasLocalCompileHarness = {
        snapshot: () => ({
          files: { ...files },
          mtimes: { ...mtimes },
          writes: [...writes],
          calls: [...calls],
        }),
        mutateExisting: (path: string, text: string, sameTimestamp: boolean) => {
          files[path] = text;
          if (!sameTimestamp) {
            nextMtime += 1;
            mtimes[path] = nextMtime;
          }
        },
      };
    },
    {
      initialFiles: { ...(options.files ?? INITIAL_FILES), ...options.extraFiles },
      detectedRuntime: options.detectedRuntime ?? null,
      rootPath: LOCAL_COMPILE_VAULT_ROOT,
      endpoint: LOCAL_COMPILE_ENDPOINT,
    },
  );
  /* Other files make another folder, for which no turn is recorded. */
  await installCompileTurnPlayer(page, options.files || options.extraFiles ? null : "records");
  await answerSourceText(page);
  await answerFlatLayouts(page);
  await serveOpenFolderFromReads(page);

  return {
    snapshot: (currentPage) =>
      currentPage.evaluate(() => {
        const harness = (window as unknown as HarnessWindow).__atlasLocalCompileHarness;
        if (!harness) throw new Error("Local Compile harness is not installed");
        return harness.snapshot();
      }),
    mutateExisting: (currentPage, text, sameTimestamp = true) =>
      currentPage.evaluate(
        ({ path, text: nextText, sameTimestamp: preserveTimestamp }) => {
          const harness = (window as unknown as HarnessWindow).__atlasLocalCompileHarness;
          if (!harness) throw new Error("Local Compile harness is not installed");
          harness.mutateExisting(path, nextText, preserveTimestamp);
        },
        { path: LOCAL_COMPILE_WIKI_PATH, text, sameTimestamp },
      ),
  };
}
