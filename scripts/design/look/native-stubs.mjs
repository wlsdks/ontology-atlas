// The native reads the faked app runtime leaves unanswered, so Unknowns, Changes and the Workshop
// draw their screens instead of a "could not read" stage: each answered by the stub its own e2e
// specs install, loaded from those fixtures rather than copied here.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { loadDesktopHarness } from "../../lib/desktop-app/open-folder-in-app.mjs";
import { askServeProgram } from "./source-text-program.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const UNKNOWNS_FIXTURE = "tests/e2e/unknowns/unknowns-screen-harness.ts";
const CHANGES_FIXTURE = "tests/e2e/projects/change-briefing-fixture.ts";
const WORKSHOP_FIXTURE = "tests/e2e/work-status-bridge.ts";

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

/** What the folder's concept documents record as unknown, as the app's `recorded_unknowns` answers. */
export async function recordedUnknowns(files) {
  const notes = Object.entries(files)
    .filter(([path]) => path.endsWith(".md") && !path.startsWith("sources/"))
    .map(([path, text]) => [path.replace(/\.md$/, ""), text]);
  const answered = await askServeProgram({ command: "recorded_unknowns_in_texts", notes });
  if ("error" in answered) throw new Error(answered.error);
  return answered.ok;
}

const FOR_YOU_LOCALES = ["en", "ko", "ja", "zh"];

/** For you's document rows of `files` in each language, as the app's `for_you_rows` answers them. */
async function forYouRows(files) {
  const notes = Object.entries(files)
    .filter(([path]) => path.endsWith(".md") && !path.startsWith("sources/"))
    .map(([path, text]) => [path.replace(/\.md$/, ""), text]);
  const byLocale = {};
  for (const locale of FOR_YOU_LOCALES) {
    const answered = await askServeProgram({ command: "for_you_rows_in_texts", notes, locale });
    if ("error" in answered) throw new Error(answered.error);
    byLocale[locale] = answered.ok;
  }
  return byLocale;
}

/** Answers For you's two commands from rows read once per language; every other command goes on. */
function answerForYouRows(byLocale) {
  const internals = window.__TAURI_INTERNALS__;
  const inner = internals.invoke.bind(internals);
  internals.invoke = (command, args = {}) => {
    const rows = byLocale[args.locale] ?? byLocale.en;
    if (command === "for_you_rows") return Promise.resolve(rows);
    if (command === "for_you_row_count") return Promise.resolve(byLocale.en.kept.length + byLocale.en.questions.length);
    return inner(command, args);
  };
}

/**
 * Worktrees of a repository where agents work on the sample's own topics: one session waits for
 * the person, two agents work, and two worktrees have no agent, one of them merged.
 */
async function workshopRows() {
  const { CLAUDE, CLAUDE_LATER, NOW_S, main, row, working } = await importFixture(WORKSHOP_FIXTURE);
  return [
    main,
    working("feat/partial-refund-points", CLAUDE),
    working("fix/coupon-minimum-on-cancel", CLAUDE_LATER),
    row("feat/reservation-hold-time", { agentProcesses: [{ pid: 301, tool: "codex", startedAt: NOW_S - 3600 }] }),
    row("docs/refund-policy-notes", { lastCommitAt: NOW_S - 2 * 86_400 }),
    row("fix/account-closure-copy", { standing: "merged", ahead: 0 }),
  ];
}

/** What the Claude Code sessions say of themselves: the first waits for approval, the second works. */
const WORKSHOP_SESSIONS = [
  { worktreeId: "feat-partial-refund-points", pid: 101, state: "waitingApproval" },
  { worktreeId: "fix-coupon-minimum-on-cancel", pid: 102, state: "working" },
];

/** Hands the Workshop's stub the sessions' answer before the page first asks. */
function answerWorkshopSessions(sessions) {
  window.__workStatusSessions?.(sessions);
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
 * The init scripts that answer Unknowns and For you from `files`, the change briefing with the Changes specs'
 * default history, and the Workshop with a few worktrees. Added after the faked runtime, they
 * apply from the next page load on.
 */
export async function nativeStubScripts(files) {
  const [{ openUnknowns }, { installBriefingRuntime }, { openWorkStatus }] = await Promise.all([
    importFixture(UNKNOWNS_FIXTURE),
    importFixture(CHANGES_FIXTURE),
    importFixture(WORKSHOP_FIXTURE),
  ]);
  const unknowns = await recordedUnknowns(files);
  const unknownsScripts = (await beyondRuntime(await record((page) => openUnknowns(page, unknowns.rows)))).map(({ script, arg }) => ({
    script,
    // The fixture's counts are a spec's; the look reports what this folder holds.
    arg: arg && typeof arg === "object" && "documentsRead" in arg ? { ...arg, ...unknowns } : arg,
  }));
  const forYouScript = { script: answerForYouRows, arg: await forYouRows(files) };
  const changesScripts = await beyondRuntime(await record((page) => installBriefingRuntime(page)));
  const rows = await workshopRows();
  const workshopScripts = await beyondRuntime(await record((page) => openWorkStatus(page, rows, {}, { load: CALM_LOAD })));
  return [
    ...unknownsScripts,
    forYouScript,
    ...changesScripts,
    { script: keepRuntimeBridge },
    ...workshopScripts,
    { script: routeWorkshopCommands },
    { script: answerWorkshopSessions, arg: WORKSHOP_SESSIONS },
  ];
}
