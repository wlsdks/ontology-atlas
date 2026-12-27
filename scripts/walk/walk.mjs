#!/usr/bin/env node
/**
 * `pnpm walk`: use the real macOS app the way a person does, with nothing on the person's screen.
 *
 * `build` copies the source to a worktree of its own, makes the edits of `harness/edits.mjs` there
 * and builds "Atlas Walk", which stays hidden, takes no focus, opens no panel and shares nothing
 * with the installed app. Each walker has a folder with an empty home, so no walker meets another's
 * state or the person's settings and keys.
 */
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { heavyArgs, leasePlan, quote } from "../lib/heavy-slots.mjs";
import { APP_FOLDER } from "../lib/web/built-folders.mjs";
import { Drive, STEPS, parseWalkStep } from "./drive.mjs";
import { countedGit, GIT_LOG } from "./idle.mjs";
import { applyNativeHarness, applyPageHarness, assertPageKeepsCopies } from "./harness/edits.mjs";
import { installStandIn } from "./stand-in-claude.mjs";
import { installStandInHand } from "./stand-in-hand.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const APP = "Atlas Walk.app";
const USAGE = `usage: pnpm walk -- <command> [--dir=<folder>]
  build [--ref=<commit>]        build the hidden app from a commit (HEAD); minutes, once it
                                has its turn among the heavy steps
  start <walker> [--lang=ko]    start this walker's app, with an empty home the first time
        [--count-git]           have the step idle:<seconds> count the Git programs too
        [--stand-in]            give it a Claude Code to chat with that calls no model
        [--at-login]            start it as macOS does at login, with no window
        [--control]             show the hand's small control on the screen, with its keys:
                                only where the person at this Mac was told
  do <walker> <step> ...        take steps in order: ${Object.keys(STEPS).join(", ")}
  stop <walker>                 end this walker's app and no other
  clean                         stop every walker and remove the folder`;

/** The build differs from the product in name, identity and window only. */
const APP_CONFIG = {
  identifier: "dev.jinan.ontology-atlas.walk",
  productName: "Atlas Walk",
  build: { beforeBuildCommand: "node --version", beforeBundleCommand: "node scripts/packaging/check-shipped-program.mjs --trial" },
  // No walk presses an app: it carries no helper, and starts the stand-in where the product starts one.
  bundle: { createUpdaterArtifacts: false, macOS: { files: null } },
  plugins: { "deep-link": { desktop: { schemes: ["ontology-atlas-walk"] } } },
};

/** The product's own window, unseen, unfocused and never throttled for being out of sight. */
export function walkConfig(product) {
  const windows = product.app.windows.map((window) => ({
    ...window, focus: false, visible: false, alwaysOnTop: true, visibleOnAllWorkspaces: true, backgroundThrottling: "disabled",
  }));
  return { ...APP_CONFIG, app: { windows } };
}

export function parseWalkArgs(argv) {
  const options = { dir: path.join(tmpdir(), "atlas-walk"), ref: "HEAD", lang: "ko", countGit: false, standIn: false, atLogin: false, showsControl: false };
  const words = [];
  for (const arg of argv) {
    if (arg === "--") continue;
    const flag = /^--(dir|ref|lang)=(.+)$/s.exec(arg);
    if (arg === "--count-git") options.countGit = true;
    else if (arg === "--stand-in") options.standIn = true;
    else if (arg === "--at-login") options.atLogin = true;
    else if (arg === "--control") options.showsControl = true;
    else if (flag) options[flag[1]] = flag[2];
    else if (arg.startsWith("--")) throw new Error(`unknown argument: ${arg}\n${USAGE}`);
    else words.push(arg);
  }
  const [command, walker, ...steps] = words;
  if (!["build", "start", "do", "stop", "clean"].includes(command)) throw new Error(USAGE);
  if (["start", "do", "stop"].includes(command) && !/^[a-z0-9-]+$/.test(walker ?? "")) {
    throw new Error(`${command} needs a walker's name in small letters, digits and hyphens\n${USAGE}`);
  }
  return { ...options, dir: path.resolve(options.dir), command, walker, steps: steps.map(parseWalkStep) };
}

function must(command, args, options = {}) {
  const done = spawnSync(command, args, { stdio: "inherit", ...options });
  if (done.status !== 0) throw new Error(`${command} ${args.join(" ")} failed`);
}

/** The arguments that start this build again in a heavy slot; null when it needs none, or holds one. */
export function buildInTurn(argv, env = process.env, { lockf } = {}) {
  if (!leasePlan(env, lockf ? { lockf } : {}).lease) return null;
  return heavyArgs([process.execPath, fileURLToPath(import.meta.url), ...argv].map(quote).join(" "), "walk build");
}

function build({ dir, ref }) {
  const inTurn = buildInTurn(process.argv.slice(2));
  if (inTurn) {
    process.exitCode = spawnSync(process.execPath, inTurn, { stdio: "inherit" }).status ?? 1;
    return;
  }
  const source = path.join(dir, "source");
  mkdirSync(dir, { recursive: true });
  if (existsSync(source)) {
    must("git", ["-C", source, "checkout", "--quiet", "--force", "--detach", commitOf(ref)]);
  } else {
    must("git", ["-C", ROOT, "worktree", "add", "--quiet", "--detach", source, commitOf(ref)]);
  }
  const within = { cwd: source, env: { ...process.env, ...QUICK_RELEASE, ATLAS_HAND_STAND_IN: installStandInHand(dir) } };
  must("pnpm", ["install", "--frozen-lockfile", "--offline", "--silent"], within);
  must("pnpm", ["mcp:build-binary"], within);
  applyPageHarness(source);
  must("pnpm", ["build:app"], within);
  assertPageKeepsCopies(path.join(source, APP_FOLDER));
  // Last, because the steps above refuse a manifest that its lock file does not match.
  applyNativeHarness(source);
  const product = JSON.parse(readFileSync(path.join(source, "src-tauri/tauri.conf.json"), "utf8"));
  must("pnpm", ["tauri", "build", "--bundles", "app", "--config", JSON.stringify(walkConfig(product))], within);
  rmSync(path.join(dir, APP), { recursive: true, force: true });
  cpSync(path.join(source, "src-tauri/target/release/bundle/macos", APP), path.join(dir, APP), { recursive: true, verbatimSymlinks: true });
  console.log(`[walk] built ${path.join(dir, APP)} from ${ref}`);
}

/** A walk needs the app soon, not small: these save about two thirds of a release build. */
const QUICK_RELEASE = {
  CARGO_PROFILE_RELEASE_LTO: "off",
  CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "16",
  CARGO_PROFILE_RELEASE_DEBUG: "0",
};

function commitOf(ref) {
  const found = spawnSync("git", ["-C", ROOT, "rev-parse", "--verify", `${ref}^{commit}`], { encoding: "utf8" });
  if (found.status !== 0) throw new Error(`--ref=${ref}: no such commit`);
  return found.stdout.trim();
}

/** The walker's running app, told from any other by its own control folder. */
function runningPid(folder) {
  const record = path.join(folder, "control/pid");
  if (!existsSync(record)) return null;
  const pid = Number(readFileSync(record, "utf8"));
  const shown = spawnSync("/bin/ps", ["-Eww", "-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout;
  return shown.includes(`WALK_DIR=${path.join(folder, "control")} `) ? pid : null;
}

/** What macOS sets for the app when a person opens it; a program started directly gets none of it. */
export function bundleEnvironment(plist) {
  const read = spawnSync("/usr/bin/plutil", ["-extract", "LSEnvironment", "json", "-o", "-", plist], { encoding: "utf8" });
  return read.status === 0 ? JSON.parse(read.stdout) : {};
}

/** What macOS calls a language where it is most spoken: `ko_KR.UTF-8`. It knows no `ko.UTF-8`, and a program given that reads no Korean name. */
export function systemLocale(lang) {
  const { language, region } = new Intl.Locale(lang).maximize();
  return `${language}_${region}.UTF-8`;
}

const START_WITHOUT_A_WINDOW_MS = 3000;

/** The app looks on its PATH before the usual folders, where the person's own Claude Code may be. */
export function programPath({ countGit, standIn }) {
  return [countGit, standIn, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].filter(Boolean).join(":");
}

async function start({ dir, walker, lang, countGit, standIn, atLogin, showsControl }) {
  const folder = path.join(dir, "walkers", walker);
  const [control, home] = [path.join(folder, "control"), path.join(folder, "home")];
  for (const made of [control, home, path.join(folder, "shots"), path.join(folder, "projects")]) mkdirSync(made, { recursive: true });
  if (runningPid(folder)) return console.log(`[walk] ${walker} is already running`);
  if (!existsSync(path.join(dir, APP))) throw new Error(`no app in ${dir}; run pnpm walk -- build first`);
  const opener = path.join(control, "open");
  writeFileSync(opener, `#!/bin/sh\necho "open $*" >> '${control}/open.log'\n`);
  chmodSync(opener, 0o755);
  const programs = path.join(control, "bin");
  rmSync(programs, { recursive: true, force: true });
  if (countGit) {
    mkdirSync(programs);
    writeFileSync(path.join(programs, "git"), countedGit(path.join(control, GIT_LOG)), { mode: 0o755 });
  }
  const standIns = standIn && installStandIn(home);
  rmSync(path.join(control, "cmd.json"), { force: true });
  const log = openSync(path.join(control, "app.log"), "a");
  const app = spawn(path.join(dir, APP, "Contents/MacOS/ontology-atlas"), [], {
    cwd: "/",
    detached: true,
    stdio: ["ignore", log, log],
    env: {
      ...bundleEnvironment(path.join(dir, APP, "Contents/Info.plist")),
      ...(atLogin ? { WALK_AT_LOGIN: "1" } : {}),
      ...(showsControl ? { WALK_SHOWS_CONTROL: "1" } : {}),
      WALK_DIR: control, HOME: home, CFFIXED_USER_HOME: home, CLAUDE_CONFIG_DIR: path.join(home, ".claude"), CODEX_HOME: path.join(home, ".codex"),
      PATH: programPath({ countGit: countGit && programs, standIn: standIns }), LANG: systemLocale(lang), TMPDIR: process.env.TMPDIR, USER: process.env.USER,
    },
  });
  app.unref();
  writeFileSync(path.join(control, "pid"), String(app.pid));
  if (atLogin) await wait(START_WITHOUT_A_WINDOW_MS);
  else await new Drive(folder).ready();
  console.log(`[walk] ${walker} runs in ${folder}; put test projects in ${folder}/projects`);
}

async function stop({ dir, walker }) {
  const folder = path.join(dir, "walkers", walker);
  const pid = runningPid(folder);
  if (!pid) return console.log(`[walk] ${walker} is not running`);
  process.kill(pid);
  while (runningPid(folder)) await wait(50);
  console.log(`[walk] ${walker} stopped`);
}

async function take({ dir, walker, steps }) {
  const folder = path.join(dir, "walkers", walker);
  if (!runningPid(folder)) throw new Error(`${walker} is not running; run pnpm walk -- start ${walker}`);
  const drive = new Drive(folder);
  try {
    for (const { name, argument } of steps) {
      const said = await STEPS[name](drive, argument);
      console.log(`${name}: ${typeof said === "object" && said ? JSON.stringify(said, null, 1) : (said ?? argument)}`);
    }
  } finally {
    await drive.finished();
  }
}

async function clean({ dir }) {
  const walkers = path.join(dir, "walkers");
  if (existsSync(walkers)) {
    for (const walker of readdirSync(walkers)) await stop({ dir, walker });
  }
  if (existsSync(path.join(dir, "source"))) must("git", ["-C", ROOT, "worktree", "remove", "--force", path.join(dir, "source")]);
  for (const made of ["walkers", "stand-in-hand", APP]) rmSync(path.join(dir, made), { recursive: true, force: true });
}

if (import.meta.main) {
  try {
    const options = parseWalkArgs(process.argv.slice(2));
    if (process.platform !== "darwin") throw new Error("pnpm walk drives the macOS app and runs only on macOS");
    await { build, start, do: take, stop, clean }[options.command](options);
  } catch (error) {
    console.error(`[walk] ${error.message}`);
    process.exitCode = 1;
  }
}
