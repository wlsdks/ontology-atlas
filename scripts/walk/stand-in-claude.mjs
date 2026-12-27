#!/usr/bin/env node
/**
 * Claude's adapter for `pnpm walk -- start <walker> --stand-in`: takes the server `atlas-hand` it is handed,
 * starts it as its own child and calls its tools as claude-agent-acp 0.119.2 does, with no model, no sign-in
 * and no download. A line of a request decides what it does with an app:
 *
 *   HAND <app>                  looks, writes into the field, presses "Add" and says what came back
 *   HAND <app> ONLY LOOK        looks
 *   HAND <app> THEN <other>     the same in one app, then in the other
 *   HAND <app> SLOW             looks and presses "Slow", which takes five seconds, for a Stop
 *   HAND <app> TWICE            presses "Add" again without a new look
 *   HAND <app> PRESS <a>, <b>   looks and presses those parts, for an app that is not our own
 *
 * It writes only where the hand lends a tool `write`. Any other request is answered as `stand-in-agent.mjs`
 * says. What it hears goes to `stand-in/claude-heard.log` in the walker's home.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { speakOnPipes, standInAgent } from "./stand-in-agent.mjs";

const SERVER = "atlas-hand";
const FIELD = "New item";
const WRITTEN = "Bread";
const MODES = [["default", "Manual"], ["acceptEdits", "Accept edits"], ["plan", "Plan"], ["auto", "Auto"], ["bypassPermissions", "Bypass permissions"]];
const NEVER_ASKS = new Set(["auto", "bypassPermissions"]);
const SAYS = { protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: {}, sessionCapabilities: { list: {} } }, agentInfo: { name: "@agentclientprotocol/claude-agent-acp", title: "Claude Agent", version: "0.119.2" }, authMethods: [] };
const REJECTED = "The user doesn't want to proceed with this tool use. The tool use was rejected. STOP what you are doing and wait for the user to tell you how to proceed.";
/** The file by which Atlas knows that a sign-in was made in it, so it asks no Keychain (`isolation/sign_in.rs`). */
const SIGNED_IN = ".atlas-signed-in-here";

/** The programs Atlas looks for, and the sign-in it asks about, in the walker's `home`; `identifier` is the app's. */
export function installStandInClaude(home, identifier) {
  const programs = path.join(home, ".local/bin");
  const folder = path.join(home, "Library/Application Support", identifier, "agent-config/claude-acp");
  for (const made of [programs, folder]) mkdirSync(made, { recursive: true });
  writeFileSync(path.join(folder, SIGNED_IN), "");
  const program = (name, body) => writeFileSync(path.join(programs, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  program("claude", `case "$*" in\n--version) echo "2.1.358 (Claude Code)" ;;\n"auth status") [ -e "$CLAUDE_CONFIG_DIR/${SIGNED_IN}" ] ;;\n*) echo "the stand-in of pnpm walk knows no: claude $*" >&2; exit 2 ;;\nesac`);
  program("claude-agent-acp", `exec '${process.execPath}' '${fileURLToPath(import.meta.url)}' "$@"`);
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

/** `join` starts one server of the protocol MCP and answers with how to call its tools. */
export function standInClaude({ join = joinServer, ...pipes }) {
  const chats = new Map();
  const chat = (sessionId) => chats.get(sessionId) ?? chats.set(sessionId, { mode: "default", server: null, allowed: new Set(), isCut: false, cut: () => {} }).get(sessionId);
  const optionsOf = (mode) => [{ id: "mode", name: "Mode", category: "mode", type: "select", currentValue: mode, options: MODES.map(([value, name]) => ({ value, name })) }];

  const program = {
    newId: () => randomUUID(),
    offers: (sessionId) => {
      const { mode } = chat(sessionId);
      return { sessionId, modes: { currentModeId: mode, availableModes: MODES.map(([id, name]) => ({ id, name })) }, configOptions: optionsOf(mode) };
    },
    opened: (sessionId, servers = []) => {
      chats.get(sessionId)?.server?.end();
      chats.delete(sessionId);
      const entry = servers.find(({ name }) => name === SERVER);
      if (entry) chat(sessionId).server = join(entry);
    },
    works: (words) => {
      const steps = handSteps(words);
      return steps && ((turn) => void work(turn, steps));
    },
  };

  const work = async (turn, steps) => {
    const state = chat(turn.sessionId);
    const { server } = state;
    state.isCut = false;
    const said = [];
    const goesOn = async (tool, given) => {
      const came = await call(turn, tool, given);
      if (state.isCut) return false;
      said.push(`${tool} ${given.app}:\n${came.text}`);
      return !came.isError;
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
    if (state.isCut) return;
    turn.answer(said.join("\n\n"));
    turn.end("end_turn");
  };

  /** One tool call as the page hears of it: told, asked for where the mode asks, made with the same number, told again. */
  const call = async (turn, tool, given) => {
    const state = chat(turn.sessionId);
    const name = `mcp__${SERVER}__${tool}`;
    const toolCallId = `toolu_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
    const about = { _meta: { claudeCode: { toolName: name } }, toolCallId };
    const shown = { name, rawInput: given, status: "pending", title: `${SERVER}: ${tool}`, kind: "other", content: [] };
    const ended = (told, more = {}) => {
      const update = { _meta: { claudeCode: { toolName: name, ...more } }, toolCallId, sessionUpdate: "tool_call_update", ...told };
      turn.update(update);
      turn.keepTool(update);
    };
    turn.update({ ...about, sessionUpdate: "tool_call", ...shown, rawInput: {} });
    turn.update({ ...about, sessionUpdate: "tool_call_update", rawInput: given });
    turn.keepTool({ ...about, sessionUpdate: "tool_call", ...shown });
    const cut = new Promise((resolve) => { state.cut = () => resolve(null); });

    if (!NEVER_ASKS.has(state.mode) && !state.allowed.has(name)) {
      const word = tool[0].toUpperCase() + tool.slice(1);
      const options = [
        { optionId: "allow-once", name: "Yes", kind: "allow_once" },
        { optionId: "allow-with-updates", name: `Yes, and don't ask again for ${word} commands`, kind: "allow_always" },
        { optionId: "reject", name: "No", kind: "reject_once" },
      ];
      const asked = { toolCallId, ...shown, _meta: { claudeCode: { toolName: name, mcpServer: { name: SERVER, source: "dynamic" } } } };
      const outcome = await Promise.race([turn.askPerson(asked, options), cut]);
      if (outcome?.optionId === "allow-with-updates") state.allowed.add(name);
      if (!outcome?.optionId?.startsWith("allow")) {
        ended({ status: "failed", rawOutput: REJECTED, content: fenced(REJECTED) }, { nonExecutionKind: "user-rejected" });
        return { text: "It was not allowed.", isError: true };
      }
    }
    const made = state.server.call(tool, given, toolCallId);
    const came = await Promise.race([made.answer, cut]);
    if (came === null) {
      made.giveUp();
      ended({ status: "failed", rawOutput: REJECTED, content: fenced(REJECTED) }, { nonExecutionKind: "user-rejected" });
      return { text: "It was stopped.", isError: true };
    }
    if (came.isError) ended({ status: "failed", rawOutput: came.text, content: fenced(came.text) });
    else ended({ status: "completed", rawOutput: [{ type: "text", text: came.text }], content: [{ type: "content", content: { type: "text", text: came.text } }] });
    return came;
  };

  const hear = standInAgent({ ...pipes, program });
  return function hearClaude(message) {
    const { id, method, params } = message;
    if (method === "initialize") pipes.say({ id, result: SAYS });
    else if (method === "session/set_mode") {
      chat(params.sessionId).mode = params.modeId;
      pipes.say({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "config_option_update", configOptions: optionsOf(params.modeId) } } });
      pipes.say({ id, result: {} });
    } else {
      // What was at work is told as failed before the turn ends, as the real one does.
      if (method === "session/cancel") return cancel(message);
      hear(message);
    }
  };

  function cancel(message) {
    const state = chat(message.params.sessionId);
    state.isCut = true;
    state.cut();
    setImmediate(() => hear(message));
  }
}

const fenced = (text) => [{ type: "content", content: { type: "text", text: `\`\`\`\n${text}\n\`\`\`` } }];

/** Starts the server as a child of this process: Atlas answers no other. */
function joinServer({ command, args, env = [] }) {
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, ...Object.fromEntries(env.map(({ name, value }) => [name, value])) } });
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
        answer: answer.then(({ content, isError = false }) => ({ text: content.map(({ text }) => text).join("\n"), isError })),
        giveUp: () => {
          answer.catch(() => {});
          tell({ method: "notifications/cancelled", params: { requestId: id, reason: "interrupted" } });
        },
      };
    },
    end: () => child.stdin.end(),
  };
}

if (import.meta.main) speakOnPipes(standInClaude, "claude-");
