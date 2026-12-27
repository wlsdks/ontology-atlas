import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { spawnWithInput } from "../lib/spawn-with-input.mjs";
import { drawn, handSteps, installStandInClaude, readCall, readKeys, standInClaude } from "./stand-in-claude.mjs";

const RECORD = "atlas-record: 7f";
const answerOf = (text, isError = false) => ({ content: [{ type: "text", text }], text, isError });

/** Lets every step that waits on nothing but promises go on. */
const settled = () => new Promise((resolve) => { setImmediate(() => setImmediate(resolve)); });

/** The stand-in over an Atlas that `decides` before a call and `answers` where it asks. */
function played({ lent = ["look", "press"], came = () => answerOf(`looked\n${RECORD}`), decides = () => "allow", answers = () => null, hasServer = true, mode } = {}) {
  const heard = [];
  const calls = [];
  const givenUp = [];
  const server = {
    tools: async () => lent,
    call: (tool, given, id) => {
      calls.push({ tool, given, id });
      return { answer: Promise.resolve(came(tool)), giveUp: () => givenUp.push(id) };
    },
  };
  const hook = async (name, report) => {
    heard.push({ name, ...report });
    if (name === "PreToolUse") return { hookSpecificOutput: { permissionDecision: decides(report) } };
    const behavior = name === "PermissionRequest" ? answers() : null;
    return behavior && { hookSpecificOutput: { decision: { behavior } } };
  };
  const claude = standInClaude({ hook, show: () => {}, server: hasServer ? server : null, mode, waits: () => new Promise(() => {}) });
  const says = async (text) => {
    void claude.takes(text);
    await settled();
  };
  const told = () => heard.map(({ name }) => name);
  return { claude, heard, calls, givenUp, says, told };
}

test("the words of a request say what is done with which app", () => {
  const add = { writes: true, presses: ["Add"] };
  assert.deepEqual(handSteps("HAND Notes"), [{ app: "Notes", ...add }]);
  assert.deepEqual(handSteps("before\nHAND System Settings ONLY LOOK\nafter"), [{ app: "System Settings", presses: [] }]);
  assert.deepEqual(handSteps("HAND Notes THEN Text Edit"), [{ app: "Notes", ...add }, { app: "Text Edit", ...add }]);
  assert.deepEqual(handSteps("HAND Notes SLOW"), [{ app: "Notes", presses: ["Slow"] }]);
  assert.deepEqual(handSteps("HAND Notes TWICE"), [{ app: "Notes", writes: true, presses: ["Add", "Add"] }]);
  assert.deepEqual(handSteps("HAND Notes PRESS 7, plus"), [{ app: "Notes", presses: ["7", "plus"] }]);
  assert.equal(handSteps("by hand, SLOW"), null);
});

test("a call has one id in each hook and at the door, and its answer is told with it", async () => {
  const { heard, calls, says, told } = played();
  await says("HAND Notes ONLY LOOK");
  assert.deepEqual(told(), ["UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop"]);
  const [, before, after, end] = heard;
  assert.deepEqual([before.tool_name, before.tool_input, before.mcp_server.source], ["mcp__atlas-hand__look", { app: "Notes" }, "dynamic"]);
  assert.deepEqual(calls, [{ tool: "look", given: { app: "Notes" }, id: before.tool_use_id }]);
  assert.deepEqual([after.tool_use_id, after.tool_response[0].text], [before.tool_use_id, `looked\n${RECORD}`]);
  assert.match(end.last_assistant_message, /atlas-record: 7f$/);
});

test("it writes only with a tool to write", async () => {
  for (const [lent, tools] of [[["look", "press"], ["look", "press"]], [["look", "press", "write"], ["look", "write", "press"]]]) {
    const { calls, says } = played({ lent });
    await says("HAND Notes");
    assert.deepEqual(calls.map(({ tool }) => tool), tools);
  }
});

test("a call that is asked for waits for the answer of Atlas or of the terminal, and a no makes none", async () => {
  const asks = { decides: ({ tool_name }) => (tool_name.endsWith("press") ? "ask" : "allow") };
  for (const [answer, made] of [["allow", 2], ["deny", 1]]) {
    const { calls, says, told } = played({ ...asks, answers: () => answer });
    await says("HAND Notes");
    assert.deepEqual([calls.length, told().at(-1)], [made, "Stop"]);
  }
  const { claude, calls, says, told } = played(asks);
  await says("HAND Notes");
  assert.deepEqual([claude.asks(), calls.length, told().at(-1)], [true, 1, "PermissionRequest"]);
  claude.picks(true);
  await settled();
  assert.deepEqual([claude.asks(), calls.length, told().at(-1)], [false, 2, "Stop"]);
});

test("where Atlas leaves it to the mode, only one that never asks makes the call unasked", async () => {
  for (const [mode, asks] of [["default", true], ["auto", false]]) {
    const { claude, says } = played({ decides: () => undefined, mode });
    await says("HAND Notes ONLY LOOK");
    assert.equal(claude.asks(), asks);
  }
});

test("an answer that is an error is told as a failure, and nothing follows it", async () => {
  const { heard, calls, says } = played({ came: () => answerOf("not_picked", true) });
  await says("HAND Notes THEN Mail");
  assert.equal(calls.length, 1);
  assert.equal(heard.find(({ name }) => name === "PostToolUseFailure").error, "not_picked");
});

test("a stop gives up the call at work and tells of it before the turn is over, and what waited goes next", async () => {
  const { claude, givenUp, says, told } = played({ came: (tool) => (tool === "press" ? new Promise(() => {}) : answerOf("looked")) });
  await says("HAND Notes SLOW");
  await says("thank you");
  claude.stops();
  await settled();
  assert.equal(givenUp.length, 1);
  assert.deepEqual(told().slice(-5), ["PreToolUse", "PostToolUseFailure", "Interrupt", "UserPromptSubmit", "Stop"]);
});

test("with no hand handed over it says so", async () => {
  const { heard, says } = played({ hasServer: false });
  await says("HAND Notes");
  assert.match(heard.at(-1).last_assistant_message, /no server atlas-hand/);
});

test("the call names its files and its message", () => {
  const call = readCall(["--resume", "s1", "--permission-mode", "plan", "--mcp-config", "/run/servers.json", "--settings=/run/settings.json", "HAND Notes"]);
  assert.deepEqual(call, { settings: "/run/settings.json", servers: "/run/servers.json", session: "s1", goesOn: true, mode: "plan", message: "HAND Notes" });
  assert.equal(readCall(["--session-id", "s1", "--settings=/run/settings.json"]).message, null);
});

test("a paste, a Return and an Escape are told apart, also where a paste comes in parts", () => {
  const keys = [];
  const does = (key, text) => keys.push([key, text]);
  assert.equal(readKeys("\x1b[200~one\rtwo", does), "\x1b[200~one\rtwo");
  assert.equal(readKeys("\x1b[200~one\rtwo\x1b[201~\r\x1b[I\x1b", does), "");
  assert.deepEqual(keys, [["paste", "one\rtwo"], ["return", "\r"], ["escape", "\x1b"]]);
  assert.match(drawn({ said: [], line: "가".repeat(60), asks: null }), /❯\u00a0가{38}\r\n {2}가{22}/);
});

const SERVER_PROGRAM = `
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const result = { "tools/list": { tools: [{ name: "look" }] }, "tools/call": { content: [{ type: "text", text: process.ppid + " " + process.env.OF_ATLAS + " " + params._meta?.["claudecode/toolUseId"] }] } }[method] ?? { protocolVersion: "2025-11-25", capabilities: {} };
  console.log(JSON.stringify({ jsonrpc: "2.0", id, result }));
});`;
const HOOK_PROGRAM = `
let told = "";
process.stdin.on("data", (part) => { told += part; }).on("end", () => {
  require("node:fs").appendFileSync(process.argv[2], told + "\\n");
  if (JSON.parse(told).hook_event_name === "PreToolUse") console.log(JSON.stringify({ hookSpecificOutput: { permissionDecision: "allow" } }));
});`;

test("the program a walker's home is given is signed in, reports to its hooks and joins the server as its own child", { skip: process.platform === "win32" }, async (context) => {
  const home = mkdtempSync(path.join(tmpdir(), "stand-in-claude-"));
  context.after(() => rmSync(home, { recursive: true, force: true }));
  installStandInClaude(home, "test.walk");
  assert.ok(existsSync(path.join(home, "Library/Application Support/test.walk/agent-config/claude-acp/.atlas-signed-in-here")));
  const program = path.join(home, ".local/bin/claude");
  assert.equal(JSON.parse(spawnWithInput(program, ["auth", "status"]).stdout).loggedIn, true);

  const file = (name, text) => {
    writeFileSync(path.join(home, name), text);
    return path.join(home, name);
  };
  const heard = path.join(home, "heard");
  const hook = [{ hooks: [{ command: process.execPath, args: [file("hook.cjs", HOOK_PROGRAM), heard] }] }];
  const settings = file("settings.json", JSON.stringify({ hooks: Object.fromEntries(["SessionStart", "PreToolUse", "PostToolUse", "Stop"].map((name) => [name, hook])) }));
  const servers = file("servers.json", JSON.stringify({ mcpServers: { "atlas-hand": { type: "stdio", command: process.execPath, args: [file("server.cjs", SERVER_PROGRAM)], env: { OF_ATLAS: "yes" } } } }));
  const { CLAUDE_CONFIG_DIR: _, ...env } = process.env;
  const agent = spawn(program, ["--session-id", "s1", "--mcp-config", servers, `--settings=${settings}`, "HAND Notes ONLY LOOK"], { cwd: home, env: { ...env, HOME: home }, stdio: ["pipe", "ignore", "inherit"] });
  context.after(() => agent.kill());
  const reports = () => (existsSync(heard) ? readFileSync(heard, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);
  for (let waited = 0; waited < 20_000 && reports().at(-1)?.hook_event_name !== "Stop"; waited += 20) await new Promise((resolve) => setTimeout(resolve, 20));
  const [begins, before, after, end] = reports();
  assert.deepEqual([begins.source, begins.session_id, end.hook_event_name], ["startup", "s1", "Stop"]);
  assert.equal(after.tool_response[0].text, `${agent.pid} yes ${before.tool_use_id}`);
  assert.match(readFileSync(end.transcript_path, "utf8"), /"type":"user".*HAND Notes ONLY LOOK/);
});
