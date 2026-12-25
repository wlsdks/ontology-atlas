import { answerSourceText } from "../../answer-source-text";
import { answerFlatLayouts } from "../../fake-layout-command";
import { serveOpenFolderFromReads } from "../../fake-open-folder";
import { expect, test, type Page } from "@playwright/test";

import { FIRST_RUN_SEEN_ENTRIES, seedFirstRunSeen } from "../../first-run-seed";
import { pickedFolderOpens } from "../../picked-folder-opens";

/**
 * A wiki with pages and no `kind:` node lands on `/library`, not on an empty map. The desktop bridge
 * is stubbed.
 */

const VAULT_ROOT = "/Users/probe/Ontology Atlas/launch";

const VAULT: Record<string, string> = {
  "sources/plan.pdf": "%PDF-1.7 plan\n",
  "wiki/_template.md": "---\ntitle: <the page name>\ncreated_by: agent:claude\ncompiled_at: 2026-01-01T00:00:00Z\nsources:\n  - sources/<file>\nsource_hash:\n  sources/<file>: <sha256>\nstatus: draft\nsummary: <one sentence>\n---\n\n## Summary\n\n<x>\n\n## Facts\n\n- <c> [[src:sources/<file>#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n",
  "wiki/plan.md": "---\ntitle: Plan\ncreated_by: agent:claude\ncompiled_at: 2026-09-06T10:00:00Z\nsources:\n  - sources/plan.pdf\nsource_hash:\n  sources/plan.pdf: 3b1f0a00000000000000000000000000000000000000000000000000000000ab\nstatus: draft\nsummary: Plan.\n---\n\n## Summary\n\nPlan.\n\n## Facts\n\n- A fact. [[src:sources/plan.pdf#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n",
};

/** One ready, verified, config-isolated runtime — the only kind in-app chat may open. */
const RUNTIME = {
  id: "claude-code",
  label: "Claude Agent",
  description: "",
  website: null,
  license: null,
  verified: true,
  icon: null,
  brandInk: null,
  launchKind: "npx",
  state: "ready",
  cliPath: "/opt/homebrew/bin/claude",
  adapterPath: null,
  adapterPackage: "@agentclientprotocol/claude-agent-acp",
  isolated: true,
};

/**
 * A small in-memory stand-in for the Rust side.
 *
 * With the runtime signal injected, Docs takes the **app's** folder path: the native
 * picker, then `TauriDirectoryHandle`, which reads every entry over `invoke`. So the
 * commands the walk calls are answered from a map, which exercises the real handle, the
 * real walk, and the real library model.
 *
 * Everything downstream of the dock stays with installed-app measurement: the adapter
 * launch, the turn, and the writes. `acp_start` is deliberately left unanswered, so a
 * failure there cannot be mistaken for the dock appearing.
 */
async function installDesktopBridge(page: Page) {
  await page.addInitScript(
    ({ files, runtime, rootPath }) => {
      const MTIME = 1_757_000_000_000;
      const encoder = new TextEncoder();
      const stampedBytes = (text: string) => {
        const body = encoder.encode(text);
        const stamped = new Uint8Array(8 + body.length);
        new DataView(stamped.buffer).setBigUint64(0, BigInt(MTIME), true);
        stamped.set(body, 8);
        return stamped.buffer;
      };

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

      const answer = (command: string, args: Record<string, unknown> = {}): unknown => {
        const relative = String(args.relativePath ?? "");
        switch (command) {
          case "pick_vault_directory":
            return rootPath;
          case "list_vault_directory":
            return listDirectory(relative);
          case "vault_path_exists":
            if (args.kind === "directory") {
              // The root itself is a directory. Without this the restore decides the
              // folder vanished and drops straight back to the first-run card.
              return relative === "" || Object.keys(files).some((path) => path.startsWith(`${relative}/`));
            }
            return relative in files;
          case "read_vault_text_file":
            if (!(relative in files)) throw new Error(`missing ${relative}`);
            return { text: files[relative], lastModified: MTIME };
          case "read_vault_binary_file":
            if (!(relative in files)) throw new Error(`missing ${relative}`);
            return stampedBytes(files[relative]);
          case "write_vault_text_file":
            files[relative] = String(args.content ?? "");
            return null;
          case "ensure_vault_directory":
            return null;
          case "hash_vault_files":
            return (args.relativePaths as string[]).map((relativePath) => ({
              relativePath,
              sha256: null,
            }));
          case "acp_prepare_adapter":
            return Promise.resolve("ready");
          case "acp_detect_runtimes":
            return [runtime];
          case "mcp_bundled_server":
            return { path: "/Applications/Ontology Atlas.app/mcp", available: true, reason: null };
          case "discover_source_candidates":
            return { candidates: [], truncated: false, unreadableRoots: [], walkedRoots: [] };
          case "discover_mcp_connectors":
            return { servers: [], problems: [] };
          case "start_vault_watch":
            return null;
          default:
            return undefined;
        }
      };

      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
        transformCallback: (cb: unknown) => cb,
        invoke: (command: string, args?: Record<string, unknown>) => {
          try {
            const value = answer(command, args ?? {});
            return value === undefined
              ? Promise.reject(new Error(`no stub for ${command}`))
              : Promise.resolve(value);
          } catch (error) {
            return Promise.reject(error);
          }
        },
      };
      (window as unknown as { isTauri?: boolean }).isTauri = true;
    },
    { files: { ...VAULT }, runtime: RUNTIME, rootPath: VAULT_ROOT },
  );
  await pickedFolderOpens(page);
  await answerSourceText(page);
  await answerFlatLayouts(page);
  await serveOpenFolderFromReads(page);
}

test.describe("A folder of pages and no nodes opens on the Library", () => {
  test.beforeEach(async ({ page }) => {
    await seedFirstRunSeen(page);
    await installDesktopBridge(page);
  });

  test("opening the folder lands on the Library with the page listed", async ({ page }) => {
    await page.goto("/en/");
    await page.waitForLoadState("networkidle");
    const door = page.getByTestId("first-run-open");
    await door.first().waitFor({ timeout: 25_000 });
    // From the press on, the map and its loader must never mount on the way, not even for the frame
    // before the redirect. Armed at the press: what mounts before it belongs to the launch.
    await page.evaluate(() => {
      const mapParts = '[data-testid="map-entry-fallback"], [data-testid="topology-command-chrome"], [data-testid="topology-map-surface"]';
      const seen = window as unknown as { mapMounted?: boolean };
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof Element && (node.matches(mapParts) || node.querySelector(mapParts))) seen.mapMounted = true;
          }
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await door.first().click();
    /*
     * The index draws one list and the header names the Wiki's page count, so that count proves the
     * page arrived; the list itself is one press away.
     */
    await expect(page.getByTestId("library-wiki-count")).toHaveText("1", { timeout: 30_000 });
    await expect(page).toHaveURL(/\/en\/library\/?/);
    expect(await page.evaluate(() => (window as unknown as { mapMounted?: boolean }).mapMounted ?? false)).toBe(false);
    /*
     * A folder with pages opens on the Wiki's home, its pages listed; the guide is behind its door, the
     * only way it opens.
     */
    await expect(page.getByTestId("library-wiki")).toBeVisible();
    await expect(page.getByTestId("library-reader-landing")).toHaveCount(0);
    await expect(page.getByTestId("library-guide-open")).toHaveCount(1);
    await expect(page.getByTestId("library-stage")).toHaveCount(0);
    // The rail reads the same files: a wiki without a map keeps the Map door, where a map is started,
    // and has no door that reads one.
    await expect(page.getByTestId("app-nav-rail-item-library")).toBeVisible();
    await expect(page.getByTestId("app-nav-rail-item-agents")).toBeVisible();
    await expect(page.getByTestId("app-nav-rail-item-map")).toBeVisible();
    await expect(page.getByTestId("app-nav-rail-item-architecture")).toHaveCount(0);
    await expect(page.getByTestId("app-nav-rail-item-insights")).toHaveCount(0);
    await expect(page.getByTestId("library-wiki")).not.toContainText("<the page name>");
  });
});

/**
 * The guide opens only from its door. It used to raise itself once per machine and covered the
 * home's one primary press, so this case seeds every first-visit key except the guide's own.
 */
test.describe("the Library guide opens only from its door", () => {
  test("a first open leaves the home uncovered, and the door opens the guide under it", async ({
    page,
  }) => {
    /*
     * Seeded by hand minus one key: `seedFirstRunSeen` and `?guides=off` both write `guide-seen`.
     * The other keys stay seeded: the docs destination raises its own first-visit overlay.
     */
    await page.addInitScript((entries: readonly (readonly [string, string])[]) => {
      for (const [key, value] of entries) {
        if (key === "atlas.library.guide-seen") continue;
        try {
          window.localStorage.setItem(key, value);
        } catch {
          /* private mode */
        }
      }
    }, FIRST_RUN_SEEN_ENTRIES);
    await page.clock.install();
    await installDesktopBridge(page);
    await page.goto("/en/");
    await page.waitForLoadState("networkidle");
    const door = page.getByTestId("first-run-open");
    await door.first().waitFor({ timeout: 25_000 });
    await door.first().click();
    await page.getByTestId("library-wiki").waitFor({ timeout: 30_000 });

    // The old guide raised itself after the home drew, so its absence is judged two seconds later.
    await page.clock.runFor(2_000);
    const guide = page.getByTestId("library-guide-popover");
    await expect(guide).toHaveCount(0);

    // From the keyboard, where focus moved onto the panel would otherwise draw the ring.
    await page.getByTestId("library-guide-open").focus();
    await page.keyboard.press("Enter");
    await expect(guide).toBeVisible();
    await expect(guide).toBeFocused();
    await expect(guide.getByRole("heading", { level: 2 })).toHaveText("How to use");
    const opener = (await page.getByTestId("library-guide-open").boundingBox())!;
    const panel = (await guide.boundingBox())!;
    expect(panel.y).toBeGreaterThanOrEqual(opener.y + opener.height);
    expect(panel.width).toBeLessThanOrEqual(560);
    expect(await guide.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("none");

    await page.keyboard.press("Escape");
    await expect(guide).toHaveCount(0);
  });
});
