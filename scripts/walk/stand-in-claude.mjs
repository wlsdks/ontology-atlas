#!/usr/bin/env node
/**
 * Claude Code for `pnpm walk -- start <walker> --stand-in`: a program with an input line that Atlas starts in
 * a terminal, reports to the hooks it is handed, takes the server `atlas-hand` it is handed and calls its tools
 * as its own child, with no model and no sign-in. A line of a request decides what it does with an app:
 *
 *   HAND <app>                  looks, writes into the field, presses "Add" and says what came back
 *   HAND <app> ONLY LOOK        looks
 *   HAND <app> THEN <other>     the same in one app, then in the other
 *   HAND <app> SLOW             looks and presses "Slow", which takes five seconds, for a Stop
 *   HAND <app> TWICE            presses "Add" again without a new look
 *   HAND <app> PRESS <a>, <b>   looks and presses those parts, for an app that is not our own
 *
 * It writes only where the hand lends a tool `write`. `SLOW` alone answers after a minute, any other request
 * at once. Its drawing is made up and holds only what Atlas reads of the real one.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const SERVER = "atlas-hand";
const FIELD = "New item";
const WRITTEN = "Bread";
const SLOW_MS = 60_000;
const VERSION = "2.1.358";
const NEVER_ASKS = new Set(["auto", "bypassPermissions"]);
/** The file by which Atlas knows that a sign-in was made in it, so it asks no Keychain (`isolation/sign_in.rs`). */
const SIGNED_IN = ".atlas-signed-in-here";

/** The program Atlas looks for, and the sign-in it asks about, in the walker's `home`; `identifier` is the app's. */
export function installStandInClaude(home, identifier) {
  const programs = path.join(home, ".local/bin");
  const folder = path.join(home, "Library/Application Support", identifier, "agent-config/claude-acp");
  for (const made of [programs, folder]) mkdirSync(made, { recursive: true });
  writeFileSync(path.join(folder, SIGNED_IN), "");
  const body = `case "$*" in
--version) echo "${VERSION} (Claude Code)" ;;
"auth status") echo '{"loggedIn": true, "authMethod": "claude.ai", "apiProvider": "firstParty"}' ;;
*) exec '${process.execPath}' '${fileURLToPath(import.meta.url)}' "$@" ;;
esac`;
  writeFileSync(path.join(programs, "claude"), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
}

/** What a request asks to be done with the hand: each step is an app and the parts to press there. */
export function handSteps(words) {
  const line = /^.*?\bHAND (.+?)\s*$/m.exec(words)?.[1];
  if (!line) return null;
  const [, own, parts] = /^(.+?) PRESS (.+)$/.exec(line) ?? [];
  if (parts) return [{ app: own, presses: parts.split(",").map((part) => part.trim()) }];
  const [, app, how] = /^(.+?)(?: (ONLY LOOK|SLOW|TWICE))?$/.exec(line);
  if (how === "ONLY LOOK") return [{ app, presses: [] }];
  if (how === "SLOW") return [{ app, presses: ["Slow"] }];
  if (how === "TWICE") return [{ app, writes: true, presses: ["Add", "Add"] }];
  return line.split(" THEN ").map((one) => ({ app: one, writes: true, presses: ["Add"] }));
}

/** What Atlas starts it with. The message, where there is one, follows the settings. */
export function readCall(args) {
  const after = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const at = args.findLastIndex((arg) => arg.startsWith("--settings="));
  const message = at >= 0 && at < args.length - 1 ? args.at(-1) : null;
  return {
    settings: at < 0 ? null : args[at].slice("--settings=".length),
    servers: after("--mcp-config") ?? null,
    session: after("--resume") ?? after("--session-id") ?? randomUUID(),
    goesOn: args.includes("--resume"),
    mode: after("--permission-mode") ?? "default",
    message,
  };
}

/**
 * The conversation, apart from its terminal. `hook` reports one event and answers with what Atlas decided,
 * `join` starts a server and answers with how to call its tools, `show` draws what changed, `record` keeps a line.
 */
export function standInClaude({ hook, show, record = () => {}, server = null, mode = "default", waits = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) }) {
  const queue = [];
  let turn = null;
  /** Answers the question on screen; `null` while there is none. */
  let choose = null;

  const says = (text) => {
    show({ said: `⏺ ${text}` });
    return text;
  };

  /** One call: told before, asked for where Atlas or the mode says so, made with the same id, and told again. */
  const call = async (tool, given) => {
    const { cut } = turn;
    const of = { tool_name: `mcp__${SERVER}__${tool}`, tool_input: given, mcp_server: { name: SERVER, source: "dynamic" }, permission_mode: mode };
    const id = `toolu_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
    const told = (await hook("PreToolUse", { tool_use_id: id, ...of }))?.hookSpecificOutput ?? {};
    if (turn.isCut) return null;
    if (told.permissionDecision === "deny") return { text: told.permissionDecisionReason ?? "It was refused.", isError: true };
    if (told.permissionDecision === "ask" || (told.permissionDecision !== "allow" && !NEVER_ASKS.has(mode))) {
      const picked = new Promise((resolve) => { choose = resolve; });
      show({ asks: `${SERVER} - ${tool}(${JSON.stringify(given)})` });
      const elsewhere = hook("PermissionRequest", { ...of, permission_suggestions: [] }).then((answer) => answer?.hookSpecificOutput?.decision?.behavior ?? new Promise(() => {}));
      const answer = await Promise.race([picked, elsewhere, cut]);
      choose = null;
      show({ asks: null });
      if (turn.isCut) return null;
      if (answer !== "allow") return { text: "It was not allowed.", isError: true };
    }
    const made = server.call(tool, given, id);
    const came = await Promise.race([made.answer, cut]);
    if (came === undefined) {
      made.giveUp();
      await hook("PostToolUseFailure", { tool_use_id: id, ...of, error: "It was stopped.", is_interrupt: true });
      return null;
    }
    if (came.isError) await hook("PostToolUseFailure", { tool_use_id: id, ...of, error: came.text, is_interrupt: false });
    else await hook("PostToolUse", { tool_use_id: id, ...of, tool_response: came.content });
    return came;
  };

  const usesHand = async (steps) => {
    const said = [];
    const goesOn = async (tool, given) => {
      const came = await call(tool, given);
      if (came) said.push(`${tool} ${given.app}:\n${came.text}`);
      return came !== null && !came.isError;
    };
    const does = async ({ app, writes, presses }, lent) => {
      if (!await goesOn("look", { app })) return false;
      if (writes && lent.includes("write") && !await goesOn("write", { app, part: FIELD, text: WRITTEN })) return false;
      for (const part of presses) if (!await goesOn("press", { app, part })) return false;
      return true;
    };
    try {
      if (!server) throw new Error(`Atlas handed over no server ${SERVER}`);
      const lent = await server.tools();
      for (const step of steps) if (!await does(step, lent)) break;
    } catch (error) {
      said.push(`The hand is out of reach: ${error.message}`);
    }
    return said.join("\n\n");
  };

  const begins = async (text) => {
    const own = { isCut: false };
    own.cut = new Promise((resolve) => {
      own.stop = () => {
        own.isCut = true;
        resolve();
      };
    });
    turn = own;
    show({ said: `❯ ${text}` });
    record("user", text);
    await hook("UserPromptSubmit", { prompt: text });
    const steps = handSteps(text);
    if (!steps && /\bSLOW\b/.test(text)) await Promise.race([waits(SLOW_MS), own.cut]);
    const answer = steps ? await usesHand(steps) : "It is done.";
    if (own.isCut) await hook("Interrupt", {});
    else {
      record("assistant", says(answer));
      await hook("Stop", { last_assistant_message: answer, background_tasks: [] });
    }
    turn = null;
    const next = queue.shift();
    if (next !== undefined) await begins(next);
  };

  return {
    starts: (goesOn) => hook("SessionStart", { source: goesOn ? "resume" : "startup" }),
    /** A message; one that comes while it works waits for the end of that turn. */
    takes: (text) => {
      if (turn === null) return begins(text);
      queue.push(text);
      return Promise.resolve();
    },
    /** Escape: it ends the turn, and with it a question. */
    stops: () => turn?.stop(),
    asks: () => choose !== null,
    picks: (isAllowed) => choose?.(isAllowed ? "allow" : "deny"),
  };
}

/** Reads keys as the terminal sends them: `paste`, `letter`, `return`, `escape`, `rubout`. Answers with what is not whole yet. */
export function readKeys(typed, does) {
  let rest = typed;
  while (rest.length > 0) {
    const pasted = /^\x1b\[200~([\s\S]*?)\x1b\[201~/.exec(rest);
    if (pasted) does("paste", pasted[1]);
    else if (rest.startsWith("\x1b[200~")) return rest;
    const key = pasted ?? /^\x1b\[[0-9;?]*[A-Za-z]/.exec(rest);
    if (!key) does(rest[0] === "\x1b" ? "escape" : rest[0] === "\r" ? "return" : rest[0] === "\x7f" ? "rubout" : "letter", rest[0]);
    rest = rest.slice(key ? key[0].length : 1);
  }
  return "";
}

/** The screen: what was said, and under it the input line between two rules, or the question in its place. */
export function drawn({ said, line, asks }, columns = 80) {
  const rule = "─".repeat(columns);
  // A letter may take two columns. A line the terminal broke itself would lack its indent.
  const rows = line.split("\r").flatMap((row) => row.match(new RegExp(`.{1,${Math.floor((columns - 4) / 2)}}`, "gu")) ?? [""]);
  const below = asks === null
    ? [rule, `❯\u00a0${rows.join("\r\n  ")}\x1b[7m \x1b[27m`, rule, "  \x1b[2m? for shortcuts\x1b[22m"]
    : [rule, ` ${asks}`, "", " Do you want to proceed?", " ❯ 1. Yes", "   2. No", "", " Esc to cancel"];
  return `\x1b[?25l\x1b[2J\x1b[H${[...said.flatMap((words) => words.split("\n")), ...below].join("\r\n")}`;
}

function runHere() {
  const { settings, servers, session, goesOn, mode, message } = readCall(process.argv.slice(2));
  const hooks = settings ? JSON.parse(readFileSync(settings, "utf8")).hooks ?? {} : {};
  const entry = servers ? JSON.parse(readFileSync(servers, "utf8")).mcpServers?.[SERVER] : undefined;
  const folder = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), ".claude"), "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-"));
  const transcript = path.join(folder, `${session}.jsonl`);
  let last = null;
  const record = (type, text) => {
    mkdirSync(folder, { recursive: true });
    const uuid = randomUUID();
    appendFileSync(transcript, `${JSON.stringify({ type, uuid, parentUuid: last, timestamp: new Date().toISOString(), sessionId: session, version: VERSION, isSidechain: false, message: { role: type, content: [{ type: "text", text }], stop_reason: "end_turn" } })}\n`);
    last = uuid;
  };
  const hook = async (name, report) => {
    const own = hooks[name]?.[0]?.hooks?.[0];
    if (!own) return null;
    const child = spawn(own.command, own.args, { stdio: ["pipe", "pipe", "ignore"] });
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify({ hook_event_name: name, session_id: session, transcript_path: transcript, cwd: process.cwd(), ...report }));
    let answer = "";
    child.stdout.on("data", (part) => { answer += part; });
    await new Promise((resolve) => { child.on("close", resolve).on("error", resolve); });
    try {
      return JSON.parse(answer);
    } catch {
      return null;
    }
  };

  const screen = { said: [], line: "", asks: null };
  const draw = () => process.stdout.write(drawn(screen, process.stdout.columns));
  const show = ({ said, ...change }) => {
    if (said !== undefined) screen.said.push(said);
    Object.assign(screen, change);
    draw();
  };
  const claude = standInClaude({ hook, show, record, server: entry ? joinServer(entry) : null, mode });
  const enters = () => {
    const text = screen.line.replaceAll("\r", "\n").trimEnd();
    show({ line: "" });
    if (text !== "") void claude.takes(text);
  };
  const does = {
    paste: (text) => { if (!claude.asks()) show({ line: screen.line + text }); },
    letter: (letter) => (claude.asks() ? "12".includes(letter) && claude.picks(letter === "1") : letter === "\x03" ? process.exit(0) : show({ line: screen.line + letter })),
    return: () => (claude.asks() ? claude.picks(true) : enters()),
    escape: () => claude.stops(),
    rubout: () => show({ line: screen.line.slice(0, -1) }),
  };
  process.stdin.setRawMode?.(true);
  process.stdin.setEncoding("utf8");
  process.stdout.write("\x1b[?2004h");
  let held = "";
  process.stdin.on("data", (typed) => { held = readKeys(held + typed, (key, text) => does[key](text)); }).on("end", () => process.exit());
  process.stdout.on("resize", draw);
  void claude.starts(goesOn).then(() => {
    draw();
    if (message) void claude.takes(message);
  });
}

/** Starts the server as a child of this process: Atlas answers no other. */
function joinServer({ command, args, env = {} }) {
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, ...env } });
  const waiting = new Map();
  let last = 0;
  let gone = null;
  const over = (why) => {
    gone ??= new Error(why);
    for (const { reject } of waiting.values()) reject(gone);
    waiting.clear();
  };
  child.on("error", (error) => over(error.message));
  child.on("close", () => over("its program ended"));
  child.stdin.on("error", () => {});
  createInterface({ input: child.stdout }).on("line", (line) => {
    const { id, result, error } = JSON.parse(line);
    const asked = waiting.get(id);
    waiting.delete(id);
    if (error) asked?.reject(new Error(error.message));
    else asked?.resolve(result);
  });
  const tell = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const ask = (method, params) => {
    last += 1;
    const id = last;
    const answer = new Promise((resolve, reject) => {
      if (gone) return reject(gone);
      waiting.set(id, { resolve, reject });
      tell({ id, method, params });
    });
    return { id, answer };
  };
  const ready = ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "claude-code", version: "2.1.358" } }).answer
    .then(() => tell({ method: "notifications/initialized" }));
  // Whoever calls a tool hears of a failure; until then nobody listens.
  ready.catch(() => {});
  return {
    tools: async () => {
      await ready;
      const { tools } = await ask("tools/list", {}).answer;
      return tools.map(({ name }) => name);
    },
    call: (name, given, toolCallId) => {
      const { id, answer } = ask("tools/call", { name, arguments: given, _meta: { "claudecode/toolUseId": toolCallId, progressToken: last } });
      return {
        answer: answer.then(({ content, isError = false }) => ({ content, text: content.map(({ text }) => text).join("\n"), isError })),
        giveUp: () => {
          answer.catch(() => {});
          tell({ method: "notifications/cancelled", params: { requestId: id, reason: "interrupted" } });
        },
      };
    },
    end: () => child.stdin.end(),
  };
}

if (import.meta.main) runHere();
