import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { appVersion, installStandInHand, standInHand } from "./stand-in-hand.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const app = { id: "com.apple.reminders", path: "/x" };
const press = (id, name, whileInFront = false) => ({ id, ask: "act", app, requirement: "x", act: { act: "press", part: { name } }, while_in_front: whileInFront });
const write = (id, words) => ({ id, ask: "act", app, requirement: "x", act: { act: "write", part: { name: "New item" }, text: words }, while_in_front: false });

function begun(settings = {}) {
  const said = [];
  const slow = [];
  let hasEnded = false;
  const hand = standInHand({
    say: (line) => said.push(line), settings: () => settings, build: "1.2.3",
    end: () => { hasEnded = true; }, later: (finish) => slow.push(finish), now: () => 0,
  });
  return { hand, said, settings, slow, last: () => said.at(-1), hasEnded: () => hasEnded };
}

test("what is written and added is in the look the act ended with", () => {
  const { hand, last } = begun();
  hand.hear(write(1, "Eggs"));
  assert.deepEqual(last().seen.as_asked, { is: "so" });
  hand.hear(press(2, "Add"));
  assert.deepEqual(last().seen.new.map(({ value }) => value), ["Eggs"]);
  assert.ok(last().seen.after.parts.some(({ value }) => value === "Eggs"));
  hand.hear(press(3, "Nothing"));
  assert.equal(last().seen.outcome, "nothing_changed");
  hand.hear(press(4, "Pay"));
  assert.deepEqual(last(), { id: 4, told: "refused", why: "gone" });
});

test("macOS asks the person only where the ask lets it", () => {
  const { hand, last } = begun({ permission: "ask first" });
  hand.hear({ id: 1, ask: "permission", app, prompts: false });
  assert.equal(last().is, "this_app_not");
  hand.hear({ id: 2, ask: "permission", app, prompts: true });
  assert.equal(last().is, "allowed");
  hand.hear({ id: 3, ask: "permission", app, prompts: false });
  assert.equal(last().is, "allowed");
});

test("a stop is answered while an act is under way, and no act below it starts", () => {
  const { hand, said, slow } = begun();
  hand.hear(press(1, "Slow"));
  hand.hear(press(2, "Add"));
  hand.hear({ id: 3, ask: "stop" });
  assert.deepEqual(said.slice(1), [{ id: 3, told: "stopped", sent: 1 }]);
  slow[0]();
  assert.deepEqual(said.slice(2).map(({ id, told }) => [id, told]), [[1, "act"], [2, "refused"]]);
  hand.hear(press(4, "Nothing"));
  assert.equal(said.at(-1).told, "act");
});

test("an act that is called back does not start, and one that went out is named", () => {
  const { hand, said, slow } = begun();
  hand.hear(press(1, "Slow"));
  hand.hear(press(2, "Add"));
  hand.hear(press(3, "Nothing"));
  hand.hear({ id: 4, ask: "call_back", act: 2 });
  assert.deepEqual(said.slice(1), [{ id: 2, told: "refused", why: "stopped" }, { id: 4, told: "stopped", sent: null }]);
  hand.hear({ id: 5, ask: "call_back", act: 1 });
  assert.deepEqual(said.at(-1), { id: 5, told: "stopped", sent: 1 });
  slow[0]();
  assert.deepEqual(said.slice(-2).map(({ id, told }) => [id, told]), [[1, "act"], [3, "act"]]);
});

test("it says what macOS would, as its settings tell it", () => {
  const { hand, settings, last } = begun({ permission: "off" });
  hand.hear({ id: 1, ask: "permission", app });
  assert.deepEqual(last(), { id: 1, told: "permission", is: "off" });
  hand.hear({ id: 2, ask: "look", app, requirement: "x" });
  assert.equal(last().why, "permission_off");
  settings.permission = "allowed";
  hand.hear({ id: 3, ask: "look", app, requirement: "x" });
  settings.inFront = true;
  hand.looksAtTheFront();
  assert.deepEqual(last(), { note: "in_front", app: app.id, is: true });
  hand.hear(press(4, "Add"));
  assert.equal(last().why, "in_front");
  hand.hear(press(5, "Add", true));
  assert.equal(last().told, "act");
});

test("an app without the requirement of a pick is refused, as the helper does", () => {
  const { hand, last } = begun();
  hand.hear({ id: 1, ask: "look", app, requirement: "" });
  assert.equal(last().why, "not_the_picked");
  hand.hear({ ...press(2, "Add"), requirement: "" });
  assert.equal(last().why, "not_the_picked");
});

test("a line that is no ask, or is numbered no higher, ends it", () => {
  for (const line of [{}, { id: 1, ask: "sing" }, { id: 0, ask: "stop" }]) {
    const { hand, hasEnded } = begun();
    hand.hear({ id: 0, ask: "stop" });
    hand.hear(line);
    assert.ok(hasEnded(), JSON.stringify(line));
  }
});

/** The lines the Rust test of the wire reads back; a field the real helper gained or lost shows here. */
test("its lines have the fields of the real helper's", () => {
  const wire = readFileSync(path.join(ROOT, "src-tauri/crates/hand-rules/src/wire.rs"), "utf8");
  const real = [...wire.matchAll(/r#"(\{.*\})"#/g)].map(([, line]) => JSON.parse(line));
  const { hand, said, settings, slow } = begun();
  hand.hear({ id: 1, ask: "permission", app: null });
  hand.hear({ id: 2, ask: "look", app, requirement: "x" });
  hand.hear(press(3, "Slow"));
  hand.hear({ id: 4, ask: "stop" });
  slow[0]();
  hand.hear(press(5, "Pay"));
  settings.inFront = true;
  hand.looksAtTheFront();
  const kind = (line) => line.told ?? (line.note ? "note" : "hello");
  const fields = (line) => Object.keys({ ...line, ...Object.fromEntries(Object.entries({ ...line.seen, ...line.look }).map(([key, value]) => [`.${key}`, value])) }).sort();
  const kinds = new Set(said.map(kind));
  assert.deepEqual([...kinds].sort(), ["act", "hello", "look", "note", "permission", "refused", "stopped"]);
  for (const line of said) {
    const same = real.find((one) => !one.ask && kind(one) === kind(line));
    assert.deepEqual(fields(line), fields(same), kind(line));
  }
});

test("the program connects, says the app's version and ends when Atlas closes", async (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "hand-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const place = path.join(folder, "s");
  const server = createServer().listen(place);
  t.after(() => server.close());
  await once(server, "listening");
  const program = spawn(installStandInHand(folder), [place], { env: { HOME: folder }, stdio: "inherit" });
  const [socket] = await once(server, "connection");
  const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
  assert.deepEqual(JSON.parse((await lines.next()).value), { v: 1, hello: "atlas-hand", build: appVersion(ROOT) });
  socket.write('{"id":7,"ask":"permission","app":null}\n');
  assert.deepEqual(JSON.parse((await lines.next()).value), { id: 7, told: "permission", is: "allowed" });
  socket.destroy();
  const [code] = await once(program, "exit");
  assert.equal(code, 0);
  assert.match(readFileSync(path.join(folder, "stand-in/hand-heard.log"), "utf8"), /"id":7/);
});
