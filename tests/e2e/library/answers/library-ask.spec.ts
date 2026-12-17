import { answerSourceText } from "../../answer-source-text";
import { answerFlatLayouts } from "../../fake-layout-command";
import { serveOpenFolderFromReads } from "../../fake-open-folder";
import { expect, test, type Page } from "@playwright/test";

import { seedFirstRunSeen } from "../../first-run-seed";
import { openWikiPlace } from "../wiki-place";

const VAULT_ROOT = "/Users/probe/Ontology Atlas/launch";

const VAULT: Record<string, string> = {
  "project.md": ["---", "kind: project", "slug: launch", "title: Launch", "---", "", "# Launch", ""].join("\n"),
  "sources/architecture.docx": "PK architecture\n",
  "sources/release-dates.csv": "date,name\n2026-09-05,launch\n",
  // The app's own record of what happened; furniture like the template, read for the header line.
  "wiki/_log.md": "# Wiki log\n\n## [2026-09-06T09:05:00Z] compile | sources/architecture.docx → architecture (new) | agent:claude\n## [2026-09-06T09:40:00Z] lint | disagreement 0 · superseded 1 | agent:claude\n",
  // The shape the starter writes. It must not count as a page or open as one.
  "wiki/_template.md": "---\ntitle: <the page name>\ncreated_by: agent:claude\ncompiled_at: 2026-01-01T00:00:00Z\nsources:\n  - sources/<file>\nsource_hash:\n  sources/<file>: <sha256>\nstatus: draft\nsummary: <one sentence>\n---\n\n## Summary\n\n<x>\n\n## Facts\n\n- <c> [[src:sources/<file>#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n",
  "wiki/architecture.md": "---\ntitle: Architecture\ncreated_by: agent:claude\ncompiled_at: 2026-09-06T10:00:00Z\nsources:\n  - sources/architecture.docx\nsource_hash:\n  sources/architecture.docx: 3b1f0a00000000000000000000000000000000000000000000000000000000ab\nstatus: draft\nsummary: Architecture.\n---\n\n## Summary\n\nArchitecture. See [[wiki/release-dates]].\n\n## Facts\n\n- A fact. [[src:sources/architecture.docx#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n",
  "wiki/release-dates.md": "---\ntitle: Release dates\ncreated_by: agent:claude\ncompiled_at: 2026-09-06T10:00:00Z\nsources:\n  - sources/release-dates.csv\nsource_hash:\n  sources/release-dates.csv: 3b1f0a00000000000000000000000000000000000000000000000000000000ab\nstatus: draft\nsummary: Release dates.\n---\n\n## Summary\n\nRelease dates.\n\n## Facts\n\n- A fact. [[src:sources/release-dates.csv#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n",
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
          case "vault_fingerprint":
            // Same rule the two walks share: Markdown, images, and everything under
            // `sources/`, by path, mtime and size — never content.
            return {
              entries: Object.entries(files)
                .filter(([path]) => path.endsWith(".md") || path.startsWith("sources/"))
                .map(([path, body]) => ({
                  relativePath: path,
                  lastModified: MTIME,
                  size: encoder.encode(body).length,
                })),
              truncated: false,
              prunedDirs: [],
            };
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
  await answerSourceText(page);
  await answerFlatLayouts(page);
  await serveOpenFolderFromReads(page);
}

/**
 * The folder is opened from Docs because the first-run card lives on the docs intent;
 * crossing the rail proves the session's folder stays attached.
 */
async function openFolder(page: Page) {
  await page.goto("/en/");
  await page.waitForLoadState("networkidle");
  const door = page.getByTestId("first-run-open");
  await door.first().waitFor({ timeout: 25_000 });
  await door.first().click();
  // Opening a folder from the first-run card lands on the map, which is where a person
  // who just chose one wants to be. The Library is one press away, so the spec crosses
  // rather than pretending the card stays put.
  await page.getByRole("heading", { name: "Map", level: 1 }).waitFor({ timeout: 30_000 });
  // Walk back the way a person would, rather than reloading: the rail link keeps the
  // open folder in the session instead of asking the restore to find it again.
  await page.getByTestId("app-nav-rail-item-library").click();
  // The wiki rows exist only in the Wiki place, which the Wiki tab opens from Sources too.
  await openWikiPlace(page);
  await page.getByTestId("library-wiki").waitFor({ timeout: 30_000 });
}

test.describe("Select a passage, ask the agent", () => {
  test.beforeEach(async ({ page }) => {
    await seedFirstRunSeen(page);
    await installDesktopBridge(page);
  });

  test("a selection inside the page raises the bar; a question sends an ask request to the dock", async ({ page }) => {
    await openFolder(page);
    await page.getByTestId("library-wiki-wiki/architecture").click();
    await page.getByTestId("library-reading-pane").waitFor({ timeout: 25_000 });
    await expect(page.getByTestId("library-selection-ask")).toHaveCount(0);

    // Select a sentence of the page body the way a drag would leave it, then release.
    const pane = page.getByTestId("library-reading-pane");
    const paragraph = pane.locator("p").filter({ hasText: /./ }).last();
    // A drag can only select a line that is on screen.
    await paragraph.scrollIntoViewIfNeeded();
    await paragraph.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await paragraph.dispatchEvent("mouseup");
    // The bar stands on screen, just above the first selected line, with its questions.
    const bar = page.getByRole("complementary", { name: "Ask the agent about the selected passage" });
    await expect(bar).toBeVisible({ timeout: 5_000 });
    await expect(bar).toBeInViewport();
    const [textBox, barBox] = await Promise.all([paragraph.boundingBox(), bar.boundingBox()]);
    // A bar measured from the wrong box sat a pane height below the text in the installed
    // app and was never seen; a bar under the text covered three lines of it.
    expect(textBox!.y - (barBox!.y + barBox!.height)).toBeGreaterThanOrEqual(0);
    expect(textBox!.y - (barBox!.y + barBox!.height)).toBeLessThan(24);
    await page.getByTestId("library-ask-evidence").click();
    const dock = page.getByTestId("library-agent-dock");
    await expect(dock).toBeVisible({ timeout: 25_000 });
    await expect(dock).toHaveAttribute("data-agent-request-kind", "ask");
    await expect(page.getByTestId("library-selection-ask")).toHaveCount(0);
  });
});
