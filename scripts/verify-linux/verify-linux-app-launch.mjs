#!/usr/bin/env node
/**
 * Launches an installed Linux app (the packaged `ontology-atlas`, or an AppImage file) with the WebView
 * verifier and requires the route it was told to open to render, as the Windows driver does: the app's
 * own verifier (`src-tauri/src/webview_verify/`) prints route arrival and a document report, and
 * `launchProblems` judges them with `validateWebviewVerifyPayload`, so a map that drew no pixels fails.
 *
 * A CI container has no display and no session bus, so this script starts its own Xvfb, waits for the
 * display number Xvfb writes once it accepts clients (`-displayfd`), and runs the app inside
 * `dbus-run-session`. An AppImage runs with `APPIMAGE_EXTRACT_AND_RUN=1`, since a container has no FUSE.
 * Every wait is on a condition with a deadline; on success the script prints `successLine`, which the
 * workflow requires as well as the exit code.
 *
 *   node scripts/verify-linux/verify-linux-app-launch.mjs --app=<ontology-atlas | file.AppImage> --vault=<folder> [--route=/en/topology/]
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

import { launchProblems } from "../verify-windows/verify-windows-app-launch.mjs";
import {
  WEBVIEW_VERIFY_ENV,
  WEBVIEW_VERIFY_PREFIX,
  WEBVIEW_VERIFY_ROUTE_ENV,
  WEBVIEW_VERIFY_VAULT_ENV,
} from "../lib/verify-macos/webview-env.mjs";

const DEFAULT_ROUTE = "/en/topology/";
// Software rendering in a cold container: the first launch unpacks an AppImage and compiles shaders.
const DEFAULT_TIMEOUT_MS = 120_000;
const DISPLAY_TIMEOUT_MS = 30_000;
const POLL_MS = 250;
const SCREEN = "1600x1000x24";

export const successLine = (route) => `[verify-linux] ${route} rendered in the installed app`;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Starts Xvfb on a free display and resolves with `:N` once Xvfb reports it ready. */
async function startXvfb() {
  const xvfb = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", SCREEN, "-nolisten", "tcp"], {
    stdio: ["ignore", "ignore", "pipe", "pipe"],
  });
  let written = "";
  let log = "";
  let failure = null;
  xvfb.stdio[3].setEncoding("utf8").on("data", (text) => (written += text));
  xvfb.stderr.setEncoding("utf8").on("data", (text) => (log += text));
  xvfb.on("error", (error) => (failure = error.message));
  xvfb.on("exit", (code, signal) => (failure ??= `Xvfb exited (code ${code}, signal ${signal})`));
  const deadline = Date.now() + DISPLAY_TIMEOUT_MS;
  while (!/\n/.test(written) && failure === null && Date.now() < deadline) await pause(POLL_MS);
  const display = /^(\d+)\n/.exec(written)?.[1];
  if (display === undefined) {
    xvfb.kill("SIGKILL");
    throw new Error(`Xvfb reported no display: ${failure ?? "timed out"}\n${log.slice(-1000)}`);
  }
  return { display: `:${display}`, xvfb };
}

/** Ends the app and every process it started: they share the process group `detached` gave it. */
function endProcessGroup(child) {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // The group is already gone.
  }
}

async function verifyLinuxAppLaunch({ app, vault, route = DEFAULT_ROUTE, timeoutMs = DEFAULT_TIMEOUT_MS, env = process.env } = {}) {
  if (!app) throw new Error("--app is required");
  if (!vault) throw new Error("--vault is required");
  const { display, xvfb } = await startXvfb();
  const appEnv = {
    ...env,
    DISPLAY: display,
    [WEBVIEW_VERIFY_ENV]: "1",
    [WEBVIEW_VERIFY_ROUTE_ENV]: route,
    [WEBVIEW_VERIFY_VAULT_ENV]: vault,
    ...(app.endsWith(".AppImage") ? { APPIMAGE_EXTRACT_AND_RUN: "1" } : {}),
  };
  delete appEnv.WAYLAND_DISPLAY;
  const child = spawn("dbus-run-session", ["--", app], { env: appEnv, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (text) => (stdout += text));
  child.stderr.setEncoding("utf8").on("data", (text) => (stderr += text));
  let exit = null;
  child.on("exit", (code, signal) => (exit = { code, signal }));
  child.on("error", (error) => (exit = { code: null, signal: null, error }));

  const deadline = Date.now() + timeoutMs;
  let problems = launchProblems(stdout, { route, vault });
  try {
    while (problems.length > 0 && Date.now() < deadline && exit === null) {
      await pause(POLL_MS);
      problems = launchProblems(stdout, { route, vault });
    }
    // The process may print its last lines and leave in the same tick.
    if (problems.length > 0) problems = launchProblems(stdout, { route, vault });
  } finally {
    endProcessGroup(child);
    xvfb.kill("SIGKILL");
  }
  if (problems.length === 0) return { ok: true, problems, stdout };
  const lead = [];
  if (exit !== null) lead.push(`the app exited early (${exit.error?.message ?? `code ${exit.code}, signal ${exit.signal}`})`);
  if (exit === null) lead.push(`the launch still failed these checks after ${timeoutMs} ms`);
  return { ok: false, problems: [...lead, ...problems], stdout, stderr };
}

function argument(argv, name) {
  return argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function isEntryPoint() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync.native(process.argv[1]) === fs.realpathSync.native(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  const argv = process.argv.slice(2);
  const route = argument(argv, "route") ?? DEFAULT_ROUTE;
  const timeoutMs = Number(argument(argv, "timeout-ms") ?? DEFAULT_TIMEOUT_MS);
  try {
    const result = await verifyLinuxAppLaunch({ app: argument(argv, "app"), vault: argument(argv, "vault"), route, timeoutMs });
    if (result.ok) {
      console.log(successLine(route));
      // The app takes a bounded number of snapshots; the log keeps how close a pass came to the end.
      const snapshots = result.stdout.split("\n").filter((line) => line.startsWith(WEBVIEW_VERIFY_PREFIX)).length;
      console.error(`[verify-linux] the map passed by snapshot ${snapshots} of the app's reports`);
    } else {
      console.error(`[verify-linux] ${route} did not render in the installed app:`);
      for (const problem of result.problems) console.error(`  - ${problem}`);
      console.error(`--- app stdout (last 2,000 characters) ---\n${result.stdout.slice(-2000)}`);
      if (result.stderr) console.error(`--- app stderr (last 2,000 characters) ---\n${result.stderr.slice(-2000)}`);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`[verify-linux] ${error.message}`);
    process.exitCode = 1;
  }
}
