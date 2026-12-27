import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createInterface } from "node:readline";

import { spawnWithInput } from "../lib/spawn-with-input.mjs";
import { handSteps, installStandInClaude, standInClaude } from "./stand-in-claude.mjs";

const ENTRY = { name: "atlas-hand", command: "/atlas/server", args: ["--relay", "/tmp/door"], env: [] };
const RECORD = "atlas-record: 7f";

/** Lets every step that waits on nothing but promises go on. */
const settled = () => new Promise((resolve) => { setImmediate(() => setImmediate(resolve)); });

function played({ lent = ["look", "press"], answers = () => ({ text: `looked\n${RECORD}`, isError: false }), servers = [ENTRY] } = {}) {
  const said = [];
  const kept = {};
  const joined = [];
  const calls = [];
  const givenUp = [];
  const hear = standInClaude({
    say: (message) => said.push(message),
    chats: { all: () => kept, change: (id, change) => void (kept[id] = change(kept[id] ?? { said: [] })) },
    write: () => {},
    later: () => {},
    join: (entry) => {
      joined.push(entry);
      return {
        tools: async () => lent,
        call: (tool, given, number) => {
          calls.push({ tool, given, number });
          return { answer: Promise.resolve(answers(tool, given)), giveUp: () => givenUp.push(number) };
        },
        end: () => joined.push("ended"),
      };
    },
  });
  const answerTo = (id) => said.find((message) => message.id === id && message.result)?.result;
  hear({ id: 1, method: "session/new", params: { cwd: "/work", mcpServers: servers } });
  const { sessionId } = answerTo(1);
  const mode = (modeId) => hear({ id: 50, method: "session/set_mode", params: { sessionId, modeId } });
  const ask = async (id, text) => {
    hear({ id, method: "session/prompt", params: { sessionId, prompt: [{ type: "text", text }] } });
    await settled();
  };
  const cards = () => said.filter(({ method }) => method === "session/request_permission");
  const allow = async (optionId = "allow-once") => {
    hear({ id: cards().at(-1).id, result: { outcome: { outcome: "selected", optionId } } });
    await settled();
  };
  const updates = () => said.filter(({ method }) => method === "session/update").map(({ params }) => params.update);
  return { said, joined, calls, givenUp, hear, answerTo, sessionId, mode, ask, cards, allow, updates };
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

test("each call has one number in its card, at the door and in what is told of it", async () => {
  const { calls, answerTo, sessionId, ask, cards, allow, updates } = played();
  assert.match(sessionId, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  await ask(2, "HAND Notes ONLY LOOK");
  const { toolCall, options } = cards()[0].params;
  assert.deepEqual([toolCall.name, toolCall.title, toolCall.rawInput], ["mcp__atlas-hand__look", "atlas-hand: look", { app: "Notes" }]);
  assert.deepEqual(options.map(({ kind }) => kind), ["allow_once", "allow_always", "reject_once"]);
  assert.deepEqual(calls, []);
  await allow();
  assert.deepEqual(calls, [{ tool: "look", given: { app: "Notes" }, number: toolCall.toolCallId }]);
  const told = updates().filter(({ toolCallId }) => toolCallId === toolCall.toolCallId);
  assert.deepEqual(told.map(({ sessionUpdate }) => sessionUpdate), ["tool_call", "tool_call_update", "tool_call_update"]);
  assert.deepEqual([told[2].status, told[2].rawOutput], ["completed", [{ type: "text", text: `looked\n${RECORD}` }]]);
  assert.deepEqual(answerTo(2), { stopReason: "end_turn" });
});

test("it asks in the mode the page set, and writes only with a tool to write", async () => {
  for (const [lent, tools] of [[["look", "press"], ["look", "press"]], [["look", "press", "write"], ["look", "write", "press"]]]) {
    const { calls, mode, ask, cards, updates } = played({ lent });
    mode("auto");
    assert.equal(updates().at(-1).configOptions[0].currentValue, "auto");
    await ask(2, "HAND Notes");
    assert.deepEqual([cards(), calls.map(({ tool }) => tool)], [[], tools]);
  }
});

test("a refused card makes no call and ends the turn", async () => {
  const { calls, answerTo, ask, allow, updates } = played();
  await ask(2, "HAND Notes");
  await allow("reject");
  assert.deepEqual([calls, answerTo(2)], [[], { stopReason: "end_turn" }]);
  assert.equal(updates().find(({ status }) => status === "failed")._meta.claudeCode.nonExecutionKind, "user-rejected");
});

test("an answer that is an error is told as failed text, and nothing follows it", async () => {
  const { calls, mode, ask, updates } = played({ answers: () => ({ text: "not_picked", isError: true }) });
  mode("auto");
  await ask(2, "HAND Notes THEN Mail");
  assert.equal(calls.length, 1);
  assert.equal(updates().find(({ status }) => status === "failed").rawOutput, "not_picked");
});

test("a stop gives up the call at work, tells it failed and then ends the turn", async () => {
  const never = new Promise(() => {});
  const { said, givenUp, hear, sessionId, mode, ask, answerTo } = played({ answers: (tool) => (tool === "press" ? never : { text: "looked", isError: false }) });
  mode("auto");
  await ask(2, "HAND Notes SLOW");
  assert.equal(answerTo(2), undefined);
  hear({ method: "session/cancel", params: { sessionId } });
  await settled();
  assert.equal(givenUp.length, 1);
  assert.deepEqual(answerTo(2), { stopReason: "cancelled" });
  const failed = said.findIndex(({ params }) => params?.update?.status === "failed");
  assert.ok(failed > 0 && failed < said.findIndex(({ id, result }) => id === 2 && result));
});

test("a load tells each call again with its number and joins the server it is handed", async () => {
  const { said, joined, hear, sessionId, mode, ask } = played();
  mode("auto");
  await ask(2, "HAND Notes ONLY LOOK");
  const before = said.length;
  hear({ id: 3, method: "session/load", params: { sessionId, mcpServers: [ENTRY] } });
  const told = said.slice(before).filter(({ method }) => method === "session/update").map(({ params }) => params.update);
  assert.deepEqual(told.map(({ sessionUpdate }) => sessionUpdate), ["user_message_chunk", "tool_call", "tool_call_update", "agent_message_chunk"]);
  assert.equal(told[1].toolCallId, told[2].toolCallId);
  assert.match(told[2].rawOutput[0].text, /\natlas-record: 7f$/);
  assert.deepEqual(joined, [ENTRY, "ended", ENTRY]);
});

test("with no hand handed over it says so", async () => {
  const { answerTo, ask, updates } = played({ servers: [] });
  await ask(2, "HAND Notes");
  assert.match(updates().at(-1).content.text, /no server atlas-hand/);
  assert.deepEqual(answerTo(2), { stopReason: "end_turn" });
});

const SERVER_PROGRAM = `
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const result = { "tools/list": { tools: [{ name: "look" }] }, "tools/call": { content: [{ type: "text", text: process.ppid + " " + params._meta?.["claudecode/toolUseId"] }] } }[method] ?? { protocolVersion: "2025-11-25", capabilities: {} };
  console.log(JSON.stringify({ jsonrpc: "2.0", id, result }));
});`;

test("the programs a walker's home is given are signed in and join the server as their own child", { skip: process.platform === "win32" }, async (context) => {
  const home = mkdtempSync(path.join(tmpdir(), "stand-in-claude-"));
  context.after(() => rmSync(home, { recursive: true, force: true }));
  installStandInClaude(home, "test.walk");
  const folder = path.join(home, "Library/Application Support/test.walk/agent-config/claude-acp");
  assert.ok(existsSync(path.join(folder, ".atlas-signed-in-here")));
  const asked = (CLAUDE_CONFIG_DIR) => spawnWithInput(path.join(home, ".local/bin/claude"), ["auth", "status"], { env: { ...process.env, CLAUDE_CONFIG_DIR } }).status;
  assert.deepEqual([asked(folder), asked(home)], [0, 1]);
  const server = path.join(home, "server.cjs");
  writeFileSync(server, SERVER_PROGRAM);
  const agent = spawn(path.join(home, ".local/bin/claude-agent-acp"), [], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, HOME: home } });
  context.after(() => agent.kill());
  const ended = once(agent, "exit");
  const lines = createInterface({ input: agent.stdout })[Symbol.asyncIterator]();
  const tell = (message) => agent.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const until = async (fits) => {
    for (;;) {
      const { value, done } = await lines.next();
      assert.ok(!done, "the stand-in ended");
      const message = JSON.parse(value);
      if (fits(message)) return message;
    }
  };
  tell({ id: 1, method: "session/new", params: { cwd: home, mcpServers: [{ name: "atlas-hand", command: process.execPath, args: [server], env: [] }] } });
  const { sessionId } = (await until(({ id }) => id === 1)).result;
  tell({ id: 2, method: "session/set_mode", params: { sessionId, modeId: "auto" } });
  tell({ id: 3, method: "session/prompt", params: { sessionId, prompt: [{ type: "text", text: "HAND Notes ONLY LOOK" }] } });
  const { params: { update } } = await until(({ params }) => params?.update?.status === "completed");
  assert.equal(update.rawOutput[0].text, `${agent.pid} ${update.toolCallId}`);
  agent.stdin.end();
  assert.deepEqual(await ended, [0, null]);
});
