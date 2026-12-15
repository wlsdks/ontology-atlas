#!/usr/bin/env node
/**
 * One API-key agent turn, then a Stop, in the built app, with nobody at the mouse. A scripted
 * model runner on 127.0.0.1 answers; the app is pointed at it through Agents › Models as a person
 * would; the panel is driven by the WebView probe (`src-tauri/src/webview_verify/agent_turn_verify.js`).
 * The verdict reads the panel, the turn's channel, the runner's request log and the throwaway
 * vault's audit file. It never quits or kills an app it did not start.
 *
 *   node scripts/verify-macos/verify-agent-turn-in-app.mjs [APP_PATH] [--locale=en|ko] [--evidence-dir=DIR] [--keep-vault]
 *
 * Without `--locale` it runs English, then Korean.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { resolveMacosExecutable } from "../lib/macos-release-names.mjs";
import {
  PROOF_SLUG,
  STOP_BUDGET_MS,
  findMarkers,
  formatStopTimings,
  parseAgentTurnVerifyPayload,
  validateAnsweredTurn,
  validateAuditLines,
  validateConnectionDrop,
  validateRequests,
  validateStoppedTurn,
} from "../lib/verify-macos/agent-turn-contract.mjs";
import { AUDIT_FILE, CAPTURED_SIGNAL, PROOF_MODEL, startAgentTurnProvider } from "../lib/verify-macos/agent-turn-provider.mjs";
import { appBundleName, names, root } from "../lib/verify-macos/context.mjs";
import { createVerifyLock, processIds, readBundleIdentifier, verifyLockPath } from "../lib/verify-macos/process-lock.mjs";
import { captureWindow } from "../lib/verify-macos/visual-evidence.mjs";
import { webviewVerifyEnvPatch } from "../lib/verify-macos/webview-env.mjs";
import { parseOnscreenWindows, readOnscreenWindows, windowCaptureTargets } from "../lib/verify-macos/window-accessibility.mjs";

export const AGENT_TURN_ENV = "ONTOLOGY_ATLAS_VERIFY_AGENT_TURN";
/** Hang detectors: launch, vault, connection check and one answered turn; then the Stop. */
const ANSWERED_TIMEOUT_MS = 240_000;
const ENDED_TIMEOUT_MS = 120_000;
const POLL_MS = 250;
const QUIT_GRACE_MS = 3000;

export function parseArgs(argv) {
  const options = {
    appPath: path.join(root, "src-tauri", "target", "release", "bundle", "macos", appBundleName),
    locales: ["en", "ko"],
    evidenceDir: path.join(root, ".tmp", "agent-turn-in-app"),
    keepVault: false,
  };
  for (const arg of argv) {
    if (arg.startsWith("--locale=")) options.locales = [arg.slice("--locale=".length)];
    else if (arg.startsWith("--evidence-dir=")) options.evidenceDir = path.resolve(arg.slice("--evidence-dir=".length));
    else if (arg === "--keep-vault") options.keepVault = true;
    else if (arg.startsWith("--")) throw new Error(`unknown option ${arg}`);
    else options.appPath = path.resolve(arg);
  }
  for (const locale of options.locales) {
    if (!["en", "ko"].includes(locale)) throw new Error(`--locale must be en or ko, not ${locale}`);
  }
  return options;
}

/**
 * The concept's text with one paragraph only the tool reply can carry to the runner: second in the
 * body, so the reply's 6,000-character cut keeps it and the map's summary of the first does not show it.
 */
export function withPlantedLine(markdown, marker) {
  const frontmatterEnd = markdown.indexOf("\n---\n", 4);
  if (!markdown.startsWith("---\n") || frontmatterEnd < 0) throw new Error("the concept has no frontmatter");
  const bodyStart = frontmatterEnd + "\n---\n".length;
  const firstText = markdown.slice(bodyStart).search(/\S/);
  const paragraphEnd = firstText < 0 ? -1 : markdown.indexOf("\n\n", bodyStart + firstText);
  const at = paragraphEnd < 0 ? markdown.length : paragraphEnd;
  return `${markdown.slice(0, at)}\n\nVerification note: ${marker}${markdown.slice(at)}`;
}

/** A copy of the dogfood vault, so no audit line or undo copy is written into the repository. */
export function prepareVault(scratch, vaultMarker) {
  const vault = path.join(scratch, "ontology");
  fs.cpSync(path.join(root, "docs", "ontology"), vault, { recursive: true });
  const concept = path.join(vault, `${PROOF_SLUG}.md`);
  fs.writeFileSync(concept, withPlantedLine(fs.readFileSync(concept, "utf8"), vaultMarker));
  fs.mkdirSync(path.join(vault, ".ontology-atlas"), { recursive: true });
  return fs.realpathSync(vault);
}

function readAuditLines(vault) {
  let raw = "";
  try {
    raw = fs.readFileSync(path.join(vault, AUDIT_FILE), "utf8");
  } catch {
    return [];
  }
  return raw.split("\n").filter((line) => line.trim()).map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForPayload(readStdout, isReady, timeoutMs) {
  const started = Date.now();
  for (;;) {
    const payload = parseAgentTurnVerifyPayload(readStdout());
    if (payload && (payload.state === "failed" || isReady(payload))) return payload;
    if (Date.now() - started > timeoutMs) return payload;
    await sleep(POLL_MS);
  }
}

/** The pid in `lsappinfo info -only pid` output (`"pid"=123`), or null. */
export function parseLsappinfoPid(text) {
  const match = /"pid"\s*=\s*(\d+)/.exec(text ?? "");
  return match ? Number(match[1]) : null;
}

function pidsLaunchServicesLists(bundleIdentifier) {
  const found = spawnSync("lsappinfo", ["find", `bundleid=${bundleIdentifier}`], { encoding: "utf8" });
  return (found.stdout ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((asn) => parseLsappinfoPid(spawnSync("lsappinfo", ["info", "-only", "pid", asn], { encoding: "utf8" }).stdout))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

/**
 * What the single-instance lock, keyed by the bundle identifier, would hand this launch to: this
 * bundle's own process, or any app listed under the same identifier. An app under another
 * identifier, the installed one included, runs beside it and is never counted.
 */
export function sameIdentifierPids(
  { bundleIdentifier, executablePath },
  { byIdentifier = pidsLaunchServicesLists, byExecutable = processIds } = {},
) {
  return [...new Set([...byIdentifier(bundleIdentifier), ...byExecutable(executablePath)])].sort((a, b) => a - b);
}

/** A window picture without bringing the app forward or touching the mouse. */
function photograph(child, outPath) {
  const windows = parseOnscreenWindows(readOnscreenWindows(), [child.pid]);
  for (const target of windowCaptureTargets(windows)) {
    const row = captureWindow(target, { keepPath: outPath });
    if (row.ok) return outPath;
  }
  return null;
}

/** Ends only the process this run started. */
async function stopApp(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGTERM");
  await Promise.race([exited, sleep(QUIT_GRACE_MS)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
    await exited;
  }
}

async function main() {
  if (process.platform !== "darwin") throw new Error("the agent-turn check runs the macOS app");
  const { locales, ...shared } = parseArgs(process.argv.slice(2));
  for (const locale of locales) {
    if (!(await runOnce({ ...shared, locale }))) {
      process.exitCode = 1;
      return;
    }
  }
}

/** One launch: a turn and a Stop in one language. Resolves to whether it passed. */
async function runOnce(options) {
  const executablePath = resolveMacosExecutable(options.appPath, names);
  if (!fs.existsSync(executablePath)) throw new Error(`no app at ${options.appPath}; build it first`);
  const bundleIdentifier = readBundleIdentifier(options.appPath);
  if (!bundleIdentifier) throw new Error(`no bundle identifier in ${options.appPath}`);
  const running = sameIdentifierPids({ bundleIdentifier, executablePath });
  if (running.length > 0) {
    throw new Error(
      `an app with the identifier ${bundleIdentifier} is running (pid ${running.join(", ")}); the single-instance lock would hand this launch to it. This check never quits it.`,
    );
  }
  const lock = createVerifyLock(verifyLockPath(options.appPath), { appPath: options.appPath });
  if (!lock.ok) throw new Error(lock.message);

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-agent-turn-"));
  const home = path.join(scratch, "home");
  fs.mkdirSync(home);
  const markers = {
    vaultMarker: `ATLAS-PROOF-VAULT-${randomBytes(8).toString("hex")}`,
    providerMarker: `ATLAS-PROOF-RUNNER-${randomBytes(8).toString("hex")}`,
  };
  const vault = prepareVault(scratch, markers.vaultMarker);
  const evidenceDir = path.join(options.evidenceDir, options.locale);
  fs.mkdirSync(evidenceDir, { recursive: true });
  const provider = await startAgentTurnProvider({ vaultPath: vault, slug: PROOF_SLUG, ...markers });
  console.log(`[agent-turn-in-app] ${options.locale}: runner ${provider.baseUrl}, vault ${vault}`);

  let child = null;
  let stdout = "";
  let stderr = "";
  const problems = [];
  const report = { locale: options.locale, appPath: options.appPath, baseUrl: provider.baseUrl, vault };
  try {
    child = spawn(executablePath, {
      cwd: path.dirname(executablePath),
      env: {
        ...process.env,
        // App data (agent undo copies, the local index) lands in this run's folder, not the person's.
        HOME: home,
        ...webviewVerifyEnvPatch({
          requireWebviewRoute: `/${options.locale}/topology/`,
          webviewFixtureVaultPath: vault,
          verifyAiSettings: true,
          aiSettingsBaseUrl: provider.baseUrl,
        }),
        [AGENT_TURN_ENV]: PROOF_SLUG,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    const launchedAt = Date.now();

    const answered = await waitForPayload(() => stdout, (payload) => payload.phase !== "setup" && payload.phase !== "answering", ANSWERED_TIMEOUT_MS);
    report.answeredShot = answered?.phase === "answered" ? photograph(child, path.join(evidenceDir, "answered.png")) : null;
    fs.writeFileSync(path.join(vault, CAPTURED_SIGNAL), String(Date.now()));
    const ended = await waitForPayload(() => stdout, (payload) => payload.state === "done", ENDED_TIMEOUT_MS);
    report.stoppedShot = ended?.state === "done" ? photograph(child, path.join(evidenceDir, "stopped.png")) : null;
    await stopApp(child);
    await provider.stop();

    if (!ended) problems.push("the probe never reported");
    else if (ended.state !== "done") problems.push(`the probe stopped at ${ended.step}: ${ended.reason || "no reason"}`);
    if (ended && !ended.tap?.installed) problems.push(`the turn's channel was not heard: ${ended?.tap?.error || "no tap"}`);
    const [answeredTurn, stoppedTurn] = ended?.turns ?? [];
    problems.push(...validateAnsweredTurn(answeredTurn));
    problems.push(...validateStoppedTurn(stoppedTurn, ended?.stop));
    const drop = ended?.stop ? validateConnectionDrop(provider.held, ended.stop) : { problems: ["no Stop was measured"], droppedMs: null };
    problems.push(...drop.problems);
    problems.push(...validateRequests(provider.requests));
    const lines = readAuditLines(vault).filter((line) => line && Date.parse(line.at) >= launchedAt - 5000);
    problems.push(...validateAuditLines(lines, { host: new URL(provider.baseUrl).host, model: PROOF_MODEL }));
    const leaks = findMarkers({ events: ended?.tap?.events ?? [], panelHtml: ended?.panelHtml ?? "" }, markers);
    problems.push(...leaks.map((where) => `a planted marker reached the WebView: ${where}`));

    Object.assign(report, {
      turns: (ended?.turns ?? []).map(({ events, ...turn }) => ({ ...turn, events: events.map((entry) => JSON.parse(entry.json)) })),
      stop: ended?.stop ?? null,
      droppedMs: drop.droppedMs,
      requests: provider.requests,
      auditLines: lines,
      leaks,
      problems,
    });
    fs.writeFileSync(path.join(evidenceDir, "evidence.json"), `${JSON.stringify(report, null, 2)}\n`);

    for (const turn of report.turns) {
      console.log(`[agent-turn-in-app] turn "${turn.question}": ${turn.status}; rows ${JSON.stringify(turn.toolLines)}; answer ${JSON.stringify(turn.answer)}; citations ${JSON.stringify(turn.citations)}; notices ${JSON.stringify(turn.notices)}; events ${turn.events.map((event) => event.kind).join(",")}`);
    }
    console.log(`[agent-turn-in-app] requests: ${provider.requests.map((row) => `${row.method} ${row.path}${row.answered ? ` (${row.answered})` : row.held ? " (held)" : ""}`).join("; ")}`);
    for (const line of lines) {
      console.log(`[agent-turn-in-app] audit ${line.purpose} ${line.outcome}/${line.httpStatus} host=${line.host} scope=${JSON.stringify(line.scope)} tools=${JSON.stringify(line.tools ?? null)} toolReplies=${JSON.stringify((line.toolReplies ?? []).map((reply) => ({ tool: reply.tool, chars: reply.chars })))}`);
    }
    console.log(`[agent-turn-in-app] Stop: ${formatStopTimings(ended?.stop, drop.droppedMs, STOP_BUDGET_MS)}`);
    console.log(`[agent-turn-in-app] pictures: ${[report.answeredShot, report.stoppedShot].filter(Boolean).join(", ") || "none"}; evidence ${path.join(evidenceDir, "evidence.json")}`);
  } finally {
    if (child) await stopApp(child);
    await provider.stop();
    lock.release();
    if (!options.keepVault) fs.rmSync(scratch, { recursive: true, force: true });
  }

  if (problems.length > 0) {
    console.error(`[agent-turn-in-app] ${options.locale}: FAILED\n- ${problems.join("\n- ")}`);
    if (stderr.trim()) console.error(`app stderr (last 40 lines):\n${stderr.trim().split("\n").slice(-40).join("\n")}`);
    return false;
  }
  console.log(`[agent-turn-in-app] ${options.locale}: passed`);
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`[agent-turn-in-app] ${error?.message ?? error}`);
    process.exitCode = 1;
  });
}
