#!/usr/bin/env node
/**
 * Claude Code for `pnpm walk -- start <walker> --stand-in`: an input line in a terminal that runs the
 * hooks it was handed and keeps the file of its conversation as Claude Code does. It calls no model, so
 * a chat can be walked with nobody signed in.
 *
 * What a message says decides what it does: `WRITE <path>` asks to write a wiki page there and writes it
 * once allowed, `HAND <app>` works in an app of this Mac where Atlas hands over its hand
 * (`stand-in-claude-hand.mjs`), `SLOW` answers for a minute, anything else for half a second. Its drawing is
 * made up, and what each key does follows `docs/research/2026-12-25-chat-over-the-real-claude-code.md`.
 * `stand-in/sessions.json` in the home folder is what its list of sessions says; there is none at first.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, constants, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { handSteps, joinServer, SERVER, workByHand } from "./stand-in-claude-hand.mjs";

const VERSION = "2.1.358";
const ANSWER = { lines: 6, everyMs: 60 };
const SLOW_ANSWER = { lines: 60, everyMs: 1000 };
/** The beginning of what Claude Code gives back for a No in its terminal. */
const NO_IN_THE_TERMINAL = "The user doesn't want to proceed with this tool use.";
const PAGE = "---\nkind: wiki\ntitle: Written\n---\n# Written\n";
const LONGEST_DRAWN = { letters: 800, lines: 3 };

/** Makes a folder of the walker's home; a link on the way could lead to the person's own programs. */
function folderWithin(home, ...names) {
  const folder = path.join(home, ...names);
  mkdirSync(folder, { recursive: true });
  if (realpathSync(folder) !== path.join(realpathSync(home), ...names)) throw new Error(`${folder} leads out of the walker's home; nothing was written`);
  return folder;
}

/** Writing to a link writes to what it points at, so what stands there goes first. */
function writeInItsPlace(file, text, options) {
  rmSync(file, { force: true });
  writeFileSync(file, text, { ...options, flag: "wx" });
}

/** This Node where Claude Code keeps its program: Atlas knows an agent by the file it runs from. */
function programOfItsOwn(home) {
  const folder = [".local", "share", "claude"];
  const program = path.join(folderWithin(home, ...folder, "versions"), VERSION);
  if (existsSync(program)) return program;
  copyFileSync(process.execPath, program, constants.COPYFILE_FICLONE);
  // A Node whose own library stands beside it looks for it there.
  const library = path.join(path.dirname(process.execPath), "../lib");
  if (existsSync(library)) symlinkSync(library, path.join(home, ...folder, "lib"));
  return program;
}

/** Puts `claude` into a walker's home, on the path of the app and of the walker's own shell. */
export function installStandIn(home) {
  const folder = folderWithin(home, ".local", "bin");
  const program = programOfItsOwn(home);
  // Atlas takes a script for a wrapper of the person's own, save one whose first line names Node.js.
  const itself = `#!${program} --disable-warning=node\nprocess.argv[1] = ${JSON.stringify(fileURLToPath(import.meta.url))};\nrequire("node:module").runMain();\n`;
  writeInItsPlace(path.join(folder, "claude"), itself, { mode: 0o755 });
  for (const profile of [".zprofile", ".bash_profile"]) writeInItsPlace(path.join(home, profile), 'export PATH="$HOME/.local/bin:$PATH"\n');
  return folder;
}

const configFolder = () => process.env.CLAUDE_CONFIG_DIR || path.join(process.env.HOME, ".claude");

/** The file of a conversation, each line after the one before it. */
function recordOf(session) {
  const folder = path.join(configFolder(), "projects", process.cwd().replaceAll(/[^a-zA-Z0-9]/g, "-"));
  const file = path.join(folder, `${session}.jsonl`);
  const lines = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
  let last = lines.at(-1)?.uuid ?? null;
  const keep = (type, content, more = {}) => {
    const line = { type, uuid: randomUUID(), parentUuid: last, sessionId: session, timestamp: new Date().toISOString(), version: VERSION, cwd: process.cwd(), message: { role: type, content, ...more } };
    last = line.uuid;
    mkdirSync(folder, { recursive: true });
    appendFileSync(file, `${JSON.stringify(line)}\n`);
  };
  const says = (part, stop_reason) => keep("assistant", [part], { model: "stand-in", stop_reason });
  return { file, isKept: lines.length > 0, keep, says };
}

/** Runs the hook of an event; gives what it answered, or null. */
function hooksOf(settings, common) {
  return (event, told = {}) => new Promise((resolve) => {
    const hook = settings.hooks?.[event]?.[0]?.hooks?.[0];
    if (!hook) return resolve(null);
    const running = spawn(hook.command, hook.args ?? [], { stdio: ["pipe", "pipe", "ignore"], ...(hook.args ? {} : { shell: true }) });
    let said = "";
    running.stdout.on("data", (more) => { said += more; });
    running.stdin.on("error", () => undefined);
    running.on("error", () => resolve(null));
    running.on("close", () => {
      try { resolve(JSON.parse(said).hookSpecificOutput ?? null); } catch { resolve(null); }
    });
    running.stdin.end(JSON.stringify({ ...common, hook_event_name: event, ...told }));
  });
}

async function talk(args) {
  const valueOf = (name) => {
    const at = args.findIndex((arg) => arg === name || arg.startsWith(`${name}=`));
    if (at < 0) return undefined;
    return args[at].startsWith(`${name}=`) ? args[at].slice(name.length + 1) : args[at + 1];
  };
  const resumed = valueOf("--resume");
  const session = resumed ?? valueOf("--session-id") ?? randomUUID();
  const record = recordOf(session);
  if (resumed && !record.isKept) {
    console.log(`No conversation found with session ID: ${resumed}`);
    process.exit(1);
  }
  const settingsFile = valueOf("--settings");
  const settings = settingsFile ? JSON.parse(readFileSync(settingsFile, "utf8")) : {};
  const mode = valueOf("--permission-mode") ?? "default";
  const hook = hooksOf(settings, { session_id: session, transcript_path: record.file, cwd: process.cwd(), permission_mode: mode });
  const serversFile = valueOf("--mcp-config");
  const entry = serversFile && JSON.parse(readFileSync(serversFile, "utf8")).mcpServers?.[SERVER];
  const server = entry ? joinServer(entry, VERSION) : null;

  const said = [];
  let line = "";
  let pasted = [];
  let question = null;
  let refusal = NO_IN_THE_TERMINAL;
  let turn = null;

  const draw = () => {
    const wide = process.stdout.columns || 80;
    const rule = "─".repeat(wide);
    const above = said.slice(-12).map((text) => `${text}\r\n`).join("");
    if (question) return void process.stdout.write(`\x1b[2J\x1b[H${above}${rule}\r\n ${question.words}\r\n\r\n ❯ 1. Yes\r\n   2. No (esc)\r\n`);
    let [typed, column] = ["", 2];
    for (const letter of line) {
      const letterWidth = /[\u1100-\uffdc]/.test(letter) ? 2 : 1;
      if (letter === "\n" || column + letterWidth > wide - 2) { typed += "\r\n  "; column = 2; }
      if (letter !== "\n") { typed += letter; column += letterWidth; }
    }
    const shown = line ? `${typed}\x1b[7m \x1b[27m` : "\x1b[2mTry something\x1b[22m";
    process.stdout.write(`\x1b[?25l\x1b[2J\x1b[H${above}${rule}\r\n❯\u00a0${shown}\r\n${rule}\r\n  \x1b[2m? for shortcuts\x1b[22m\r\n`);
  };
  const tell = (text) => { said.push(text); draw(); };

  /** Asks the hook and the terminal at once; whichever answers first decides. */
  const isAllowed = async ({ tool_use_id: _, ...call }, words) => {
    const inTheTerminal = new Promise((answer) => { question = { words, answer }; });
    draw();
    const byTheHook = hook("PermissionRequest", call).then((told) => {
      refusal = told?.decision?.message ?? NO_IN_THE_TERMINAL;
      return told?.decision ? told.decision.behavior === "allow" : inTheTerminal;
    });
    const answer = await Promise.race([inTheTerminal, byTheHook]);
    question = null;
    draw();
    return answer;
  };

  const write = async (file) => {
    const call = { tool_use_id: `toolu_${randomUUID()}`, tool_name: "Write", tool_input: { file_path: path.resolve(file), content: PAGE } };
    record.says({ type: "tool_use", id: call.tool_use_id, name: call.tool_name, input: call.tool_input }, "tool_use");
    const judged = (await hook("PreToolUse", call))?.permissionDecision;
    const mayWrite = judged === "allow" || (judged !== "deny" && await isAllowed(call, `Do you want to write ${call.tool_input.file_path}?`));
    if (mayWrite) {
      mkdirSync(path.dirname(call.tool_input.file_path), { recursive: true });
      writeFileSync(call.tool_input.file_path, PAGE);
      await hook("PostToolUse", { ...call, tool_response: { type: "create", filePath: call.tool_input.file_path, content: PAGE, originalFile: null } });
    }
    record.keep("user", [{ type: "tool_result", tool_use_id: call.tool_use_id, is_error: !mayWrite, content: mayWrite ? "Written." : refusal }]);
    return mayWrite ? "Wrote it." : "Did not write it.";
  };

  const answer = async (text) => {
    const stopping = new AbortController();
    const mine = { id: randomUUID(), isStopped: false, stop: () => stopping.abort() };
    turn = mine;
    await hook("UserPromptSubmit", { prompt: text });
    record.keep("user", text);
    const file = /WRITE (\S+)/.exec(text)?.[1];
    const steps = handSteps(text);
    const { lines, everyMs } = file || steps ? { lines: 1, everyMs: 0 } : text.includes("SLOW") ? SLOW_ANSWER : ANSWER;
    const did = file ? await write(file) : steps && await workByHand(steps, {
      server, hook, mode, stopped: stopping.signal,
      isAllowed: (call) => isAllowed(call, `Do you want to call ${call.tool_name}(${JSON.stringify(call.tool_input)})?`),
    });
    const message = randomUUID();
    let whole = "";
    for (let index = 0; index < lines && !mine.isStopped; index += 1) {
      await wait(everyMs, undefined, { signal: stopping.signal }).catch(() => undefined);
      if (mine.isStopped) break;
      const delta = did ?? `Line ${index + 1} of the answer, long enough to wrap in a narrow panel and to scroll.\n\n`;
      whole += delta;
      tell(`⏺ ${delta.trim()}`);
      await hook("MessageDisplay", { turn_id: mine.id, message_id: message, index, final: index === lines - 1, delta });
    }
    if (whole) record.says({ type: "text", text: whole }, mine.isStopped ? null : "end_turn");
    if (mine.isStopped) {
      record.keep("user", [{ type: "text", text: "[Request interrupted by user]" }]);
      await hook("Interrupt");
    } else await hook("Stop", { last_assistant_message: whole, background_tasks: [] });
    if (turn === mine) turn = null;
    draw();
  };

  let going = Promise.resolve();
  const enter = () => {
    const text = line.replace(/\[Pasted text #(\d+) \+\d+ lines\]/g, (_, number) => pasted[number - 1]).trimEnd();
    [line, pasted] = ["", []];
    if (!text) return;
    tell(`❯ ${text.slice(0, 200)}`);
    going = going.then(() => answer(text));
  };
  const paste = (text) => {
    const lines = text.split("\n").length;
    if (text.length <= LONGEST_DRAWN.letters && lines <= LONGEST_DRAWN.lines) line += text;
    else line += `[Pasted text #${pasted.push(text)} +${lines} lines]`;
  };
  const escape = () => {
    if (question) return question.answer(false);
    if (!turn || turn.isStopped) return;
    turn.isStopped = true;
    turn.stop();
  };

  let held = "";
  const keys = [
    [/^\x1b\[200~([^]*?)\x1b\[201~/, ([, text]) => question || paste(text.replaceAll("\r", "\n"))],
    [/^\x1b\[[0-9;]*[A-Za-z]/, () => undefined],
    [/^\x1b(?!\[)/, escape],
    [/^\r/, () => (question ? question.answer(true) : enter())],
    [/^\x7f/, () => { line = [...line].slice(0, -1).join(""); }],
    [/^\x03/, async () => { await hook("SessionEnd"); process.exit(0); }],
    [/^[^\x1b]/u, ([letter]) => {
      if (!question) line += letter;
      else if ("12".includes(letter)) question.answer(letter === "1");
    }],
  ];
  process.stdin.setRawMode?.(true);
  process.stdin.setEncoding("utf8");
  process.stdout.on("resize", draw);
  process.stdout.write("\x1b[?2004h");
  await hook("SessionStart", { source: resumed ? "resume" : "startup" });
  draw();
  if (args.includes("--")) {
    line = args.at(-1);
    enter();
  }
  process.stdin.on("end", () => process.exit(0));
  process.stdin.on("data", (more) => {
    held += more;
    for (let key; (key = keys.find(([form]) => form.test(held)));) {
      const [form, does] = key;
      const found = form.exec(held);
      held = held.slice(found[0].length);
      does(found);
    }
    draw();
  });
}

/** What a walk has the list of sessions say, as Claude Code prints it. */
const listedSessions = () => path.join(process.env.HOME, "stand-in", "sessions.json");

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes("--version")) console.log(`${VERSION} (Claude Code)`);
  else if (args[0] === "auth") console.log(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", email: "walker@example.com", configDirectory: configFolder() }));
  else if (args[0] === "agents") console.log(existsSync(listedSessions()) ? readFileSync(listedSessions(), "utf8") : "[]");
  else if (args[0] && !args[0].startsWith("-")) process.exitCode = 1;
  else await talk(args);
}
