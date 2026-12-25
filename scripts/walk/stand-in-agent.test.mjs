import assert from "node:assert/strict";
import { test } from "node:test";

import { standInAgent } from "./stand-in-agent.mjs";

function played() {
  const said = [];
  const kept = {};
  const written = [];
  const waiting = [];
  const hear = standInAgent({
    say: (message) => said.push(message),
    chats: { all: () => kept, change: (id, change) => void (kept[id] = change(kept[id] ?? { said: [] })) },
    write: (file) => written.push(file),
    later: (step) => waiting.push(step),
  });
  const answerTo = (id) => said.find((message) => message.id === id && message.result)?.result;
  hear({ id: 1, method: "session/new", params: { cwd: "/work" } });
  const { sessionId } = answerTo(1);
  const ask = (id, text) => hear({ id, method: "session/prompt", params: { sessionId, prompt: [{ type: "text", text }] } });
  const pass = () => { while (waiting.length > 0) waiting.shift()(); };
  return { said, written, waiting, hear, answerTo, sessionId, ask, pass };
}

test("it writes only what was allowed", () => {
  for (const [optionId, files] of [["allow_once", ["/work/a.md"]], ["reject_once", []]]) {
    const { said, written, hear, answerTo, ask } = played();
    ask(2, "WRITE /work/a.md");
    const { id } = said.find(({ method }) => method === "session/request_permission");
    assert.deepEqual(written, []);
    hear({ id, result: { outcome: { outcome: "selected", optionId } } });
    assert.deepEqual(written, files);
    assert.deepEqual(answerTo(2), { stopReason: "end_turn" });
  }
});

test("a stop ends a slow answer, and a load tells what was said until then", () => {
  const { said, waiting, hear, answerTo, sessionId, ask, pass } = played();
  ask(2, "SLOW");
  waiting.shift()();
  hear({ method: "session/cancel", params: { sessionId } });
  pass();
  assert.deepEqual(answerTo(2), { stopReason: "cancelled" });
  const before = said.length;
  hear({ id: 3, method: "session/load", params: { sessionId } });
  const told = said.slice(before).filter(({ method }) => method === "session/update");
  assert.deepEqual(told.map(({ params }) => params.update.sessionUpdate), ["user_message_chunk", "agent_message_chunk"]);
});
