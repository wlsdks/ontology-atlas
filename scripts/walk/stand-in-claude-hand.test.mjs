import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { handSteps, workByHand } from "./stand-in-claude-hand.mjs";
import { installStandIn } from "./stand-in-claude.mjs";

const RECORD = "atlas-record: 7f";
const answerOf = (text, isError = false) => ({ content: [{ type: "text", text }], text, isError });

/** Uses the hand as `words` say, over an Atlas that `decides` before a call and a person who `allows`. */
async function played(words, { lent = ["look", "press"], came = () => answerOf(`looked\n${RECORD}`), decides = () => "allow", allows = () => true, hasServer = true, mode = "default", stopAt } = {}) {
  const heard = [];
  const calls = [];
  const asked = [];
  const givenUp = [];
  const turn = new AbortController();
  const server = {
    tools: async () => lent,
    call: (tool, given, id) => {
      calls.push({ tool, given, id });
      if (tool === stopAt) turn.abort();
      return { answer: tool === stopAt ? new Promise(() => {}) : Promise.resolve(came(tool)), giveUp: () => givenUp.push(id) };
    },
  };
  const hook = async (name, report) => {
    heard.push({ name, ...report });
    return name === "PreToolUse" ? { permissionDecision: decides(report) } : null;
  };
  const isAllowed = async (call) => {
    asked.push(call.tool_name);
    return allows();
  };
  const said = await workByHand(handSteps(words), { server: hasServer ? server : null, hook, isAllowed, mode, stopped: turn.signal });
  return { said, heard, calls, asked, givenUp };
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
  const { said, heard, calls } = await played("HAND Notes ONLY LOOK");
  const [before, after] = heard;
  assert.deepEqual(heard.map(({ name }) => name), ["PreToolUse", "PostToolUse"]);
  assert.deepEqual([before.tool_name, before.tool_input, before.mcp_server.source], ["mcp__atlas-hand__look", { app: "Notes" }, "dynamic"]);
  assert.deepEqual(calls, [{ tool: "look", given: { app: "Notes" }, id: before.tool_use_id }]);
  assert.deepEqual([after.tool_use_id, after.tool_response[0].text], [before.tool_use_id, `looked\n${RECORD}`]);
  assert.match(said, /atlas-record: 7f$/);
});

test("it writes only with a tool to write", async () => {
  for (const [lent, tools] of [[["look", "press"], ["look", "press"]], [["look", "press", "write"], ["look", "write", "press"]]]) {
    const { calls } = await played("HAND Notes", { lent });
    assert.deepEqual(calls.map(({ tool }) => tool), tools);
  }
});

test("a call that is asked for is made after a yes, and a no makes none", async () => {
  const decides = ({ tool_name }) => (tool_name.endsWith("press") ? "ask" : "allow");
  for (const [may, made] of [[true, 2], [false, 1]]) {
    const { calls, asked } = await played("HAND Notes", { decides, allows: () => may });
    assert.deepEqual([calls.length, asked], [made, ["mcp__atlas-hand__press"]]);
  }
});

test("where Atlas leaves it to the mode, only one that never asks makes the call unasked", async () => {
  for (const [mode, asks] of [["default", 1], ["auto", 0]]) {
    const { asked } = await played("HAND Notes ONLY LOOK", { decides: () => undefined, mode });
    assert.equal(asked.length, asks);
  }
});

test("an answer that is an error is told as a failure, and nothing follows it", async () => {
  const { heard, calls } = await played("HAND Notes THEN Mail", { came: () => answerOf("not_picked", true) });
  assert.equal(calls.length, 1);
  assert.equal(heard.find(({ name }) => name === "PostToolUseFailure").error, "not_picked");
});

test("a stop gives up the call at work, tells of it and makes no other", async () => {
  const { heard, calls, givenUp } = await played("HAND Notes TWICE", { stopAt: "press" });
  assert.deepEqual([calls.length, givenUp], [2, [calls[1].id]]);
  assert.deepEqual([heard.at(-1).name, heard.at(-1).is_interrupt], ["PostToolUseFailure", true]);
});

test("with no hand handed over it says so", async () => {
  assert.match((await played("HAND Notes", { hasServer: false })).said, /no server atlas-hand/);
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
  const name = JSON.parse(told).hook_event_name;
  if (name === "Stop") process.kill(process.ppid);
  if (name === "PreToolUse") console.log(JSON.stringify({ hookSpecificOutput: { permissionDecision: "allow" } }));
});`;

test("the program uses the hand in the message it is started with, and the server is its own child", { skip: process.platform === "win32", timeout: 30_000 }, async (context) => {
  const home = mkdtempSync(path.join(tmpdir(), "stand-in-hand-"));
  context.after(() => rmSync(home, { recursive: true, force: true }));
  const program = path.join(installStandIn(home), "claude");
  const file = (name, text) => {
    writeFileSync(path.join(home, name), text);
    return path.join(home, name);
  };
  const heard = path.join(home, "heard");
  const hook = [{ hooks: [{ command: process.execPath, args: [file("hook.cjs", HOOK_PROGRAM), heard] }] }];
  const settings = file("settings.json", JSON.stringify({ hooks: Object.fromEntries(["PreToolUse", "PostToolUse", "Stop"].map((name) => [name, hook])) }));
  const servers = file("servers.json", JSON.stringify({ mcpServers: { "atlas-hand": { type: "stdio", command: process.execPath, args: [file("server.cjs", SERVER_PROGRAM)], env: { OF_ATLAS: "yes" } } } }));
  const agent = spawn(program, ["--session-id", "s1", "--mcp-config", servers, `--settings=${settings}`, "--", "HAND Notes ONLY LOOK"], { cwd: home, env: { PATH: process.env.PATH, HOME: home }, stdio: ["pipe", "ignore", "inherit"] });
  context.after(() => agent.kill());
  await once(agent, "exit");
  const [before, after, end] = readFileSync(heard, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(after.tool_response[0].text, `${agent.pid} yes ${before.tool_use_id}`);
  assert.match(readFileSync(end.transcript_path, "utf8"), /"type":"user".*HAND Notes ONLY LOOK/);
});
