// The native reads the faked app runtime leaves unanswered, so Unknowns, Changes and the Workshop
// draw their screens instead of a "could not read" stage: each answered by the stub its own e2e
// specs install, loaded from those fixtures rather than copied here.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { loadDesktopHarness } from "../../lib/desktop-app/open-folder-in-app.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const UNKNOWNS_FIXTURE = "tests/e2e/unknowns/unknowns-screen-harness.ts";
const CHANGES_FIXTURE = "tests/e2e/projects/change-briefing-fixture.ts";
const WORKSHOP_FIXTURE = "tests/e2e/work-status-bridge.ts";

/** The headings `uncertainty_items` (vault-document) reads a concept's unknowns under. */
const UNCERTAINTY_HEADINGS = new Set(["uncertainty", "open questions", "unknowns", "not checked", "confidence"]);
const HUMAN_DECIDES = "human_decides";
/** Folders the native walk leaves out: wiki pages keep their questions, sources are not concepts. */
const UNWALKED_FOLDERS = ["wiki/", "sources/"];

async function importFixture(relative) {
  await loadDesktopHarness();
  return import(pathToFileURL(path.join(ROOT, relative)).href);
}

/**
 * A stand-in page that keeps every init script a fixture adds, in order, and does nothing else
 * it is asked: no navigation, no press, no wait.
 */
function recordingPage() {
  const scripts = [];
  let navigated = false;
  const locator = { click: async () => {}, waitFor: async () => {} };
  const page = {
    addInitScript: async (script, arg) => {
      scripts.push({ script, arg });
    },
    goto: async () => {
      navigated = true;
    },
    setViewportSize: async () => {},
    exposeFunction: async () => {},
    exposeBinding: async () => {},
    getByTestId: () => locator,
  };
  return { page, scripts, navigated: () => navigated };
}

/**
 * The init scripts `open(page)` adds. A fixture that checks the screen it opened fails on the
 * stand-in, which has no screen; that failure after its navigation is the end of its setup, and
 * any failure before one is a broken fixture.
 */
async function record(open) {
  const recorder = recordingPage();
  try {
    await open(recorder.page);
  } catch (error) {
    if (!recorder.navigated()) throw error;
  }
  return recorder.scripts;
}

/** What a fixture adds beyond the faked runtime itself, which the look installs with its own folder. */
async function beyondRuntime(scripts) {
  const { installDesktopRailRuntime } = await loadDesktopHarness();
  const runtime = new Set((await record((page) => installDesktopRailRuntime(page))).map(({ script }) => String(script)));
  return scripts.filter(({ script }) => !runtime.has(String(script)));
}

/** `key: value` of a frontmatter line, unquoted; `null` when the line is absent. */
function frontmatterText(frontmatter, key) {
  const match = frontmatter.match(new RegExp(`^${key}:[ \\t]*(.*)$`, "m"));
  if (!match) return null;
  const value = match[1].trim();
  return /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
}

/** Backticked tokens that read as repository paths: relative, with a `/`, a folder or a named file. */
function pathsNamed(statement) {
  const tokens = statement.split("`").filter((_, index) => index % 2 === 1);
  const paths = tokens
    .map((token) => token.replace(/[:#]L\d+(?:-L\d+)?$/, ""))
    .filter((token) => !/^[/.]|\s|:\/\//.test(token) && token.includes("/") && (token.endsWith("/") || /\.[a-z][a-z0-9]*$/i.test(token)));
  return [...new Set(paths)];
}

/** The open items of the first uncertainty section of `lines`, each with its 1-based file line. */
function uncertaintyItems(lines, firstLine) {
  const start = lines.findIndex((line) => {
    const heading = line.match(/^##\s+(.+?)\s*#*\s*$/);
    return heading && UNCERTAINTY_HEADINGS.has(heading[1].toLowerCase());
  });
  if (start === -1) return [];
  const items = [];
  for (let index = start + 1; index < lines.length && !/^#{1,2}\s/.test(lines[index]); index += 1) {
    const item = lines[index].match(/^(?:[-*+]|\d{1,9}[.)])\s+(.*)$/);
    if (!item) continue;
    const task = item[1].match(/^\[([ xX])\]\s+(.*)$/);
    if (task && task[1] !== " ") continue;
    const statement = (task ? task[2] : item[1]).trim();
    if (!statement || /^not mapped yet:/i.test(statement)) continue;
    const state = task ? "needsRun" : /[?？]$/.test(statement) ? "question" : "unread";
    items.push({ line: firstLine + index, statement, state, paths: pathsNamed(statement) });
  }
  return items;
}

/**
 * What the folder's concept documents record as unknown, in the shape `recorded_unknowns` answers:
 * a reserved document's row first, then the open items of its uncertainty section. A plain reading
 * of the same rules as `vault-document`'s walk, enough for a look; the app's answer is the Rust one.
 */
export function recordedUnknowns(files) {
  const rows = [];
  let documentsRead = 0;
  for (const slugPath of Object.keys(files).sort()) {
    if (UNWALKED_FOLDERS.some((folder) => slugPath.startsWith(folder))) continue;
    const text = files[slugPath].replace(/\r\n?/g, "\n");
    const head = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
    if (!head || !frontmatterText(head[1], "kind")) continue;
    documentsRead += 1;
    const slug = slugPath.replace(/\.md$/, "");
    if (frontmatterText(head[1], "review_state") === HUMAN_DECIDES) {
      rows.push({ slug, line: null, statement: frontmatterText(head[1], "review_note") ?? "", state: "raised", paths: [] });
    }
    const bodyLines = text.slice(head[0].length).split("\n");
    const linesBeforeBody = head[0].split("\n").length - (head[0].endsWith("\n") ? 1 : 0);
    rows.push(...uncertaintyItems(bodyLines, linesBeforeBody + 1).map((item) => ({ slug, ...item })));
  }
  return { rows, documentsRead, documentsUnreadable: 0 };
}

/** Worktrees of a repository where agents work on the sample's own topics. */
async function workshopRows() {
  const { CLAUDE, CLAUDE_LATER, NOW_S, main, row, working } = await importFixture(WORKSHOP_FIXTURE);
  return [
    main,
    working("feat/partial-refund-points", CLAUDE),
    working("fix/coupon-minimum-on-cancel", CLAUDE_LATER),
    row("feat/reservation-hold-time", { agentProcesses: [{ pid: 301, tool: "codex", startedAt: NOW_S - 3600 }] }),
    row("fix/account-closure-copy", { standing: "merged", ahead: 0 }),
  ];
}

const GIB = 1024 ** 3;
/** A computer at ordinary load, so the Workshop's load row shows figures rather than "not read". */
const CALM_LOAD = {
  status: "read",
  worktrees: {},
  outside: [],
  sessions: {},
  mac: { memoryUsedBytes: 21 * GIB, memoryTotalBytes: 32 * GIB, pressure: "normal", cpuCores: 3.1, coreCount: 10, gpuPercent: 12, loadAverage1: 2.4, loadAverage5: 2.1 },
};

/** Keeps the faked runtime's bridge aside before the Workshop's stub takes the window's. */
function keepRuntimeBridge() {
  const target = window;
  target.__lookRuntime = { internals: target.__TAURI_INTERNALS__, events: target.__TAURI_EVENT_PLUGIN_INTERNALS__ };
}

/** Puts the runtime's bridge back and hands only the Workshop's own commands to its stub. */
function routeWorkshopCommands() {
  const target = window;
  const workshop = target.__TAURI_INTERNALS__;
  const { internals, events } = target.__lookRuntime;
  target.__TAURI_INTERNALS__ = internals;
  target.__TAURI_EVENT_PLUGIN_INTERNALS__ = events;
  const runtime = internals.invoke.bind(internals);
  internals.invoke = (command, args) => (command.startsWith("work_status_") ? workshop.invoke(command, args) : runtime(command, args));
}

/**
 * The init scripts that answer Unknowns from `files`, the change briefing with the Changes specs'
 * default history, and the Workshop with a few worktrees. Added after the faked runtime, they
 * apply from the next page load on.
 */
export async function nativeStubScripts(files) {
  const [{ openUnknowns }, { installBriefingRuntime }, { openWorkStatus }] = await Promise.all([
    importFixture(UNKNOWNS_FIXTURE),
    importFixture(CHANGES_FIXTURE),
    importFixture(WORKSHOP_FIXTURE),
  ]);
  const unknowns = recordedUnknowns(files);
  const unknownsScripts = (await beyondRuntime(await record((page) => openUnknowns(page, unknowns.rows)))).map(({ script, arg }) => ({
    script,
    // The fixture's counts are a spec's; the look reports what this folder holds.
    arg: arg && typeof arg === "object" && "documentsRead" in arg ? { ...arg, ...unknowns } : arg,
  }));
  const changesScripts = await beyondRuntime(await record((page) => installBriefingRuntime(page)));
  const rows = await workshopRows();
  const workshopScripts = await beyondRuntime(await record((page) => openWorkStatus(page, rows, {}, { load: CALM_LOAD })));
  return [
    ...unknownsScripts,
    ...changesScripts,
    { script: keepRuntimeBridge },
    ...workshopScripts,
    { script: routeWorkshopCommands },
  ];
}
