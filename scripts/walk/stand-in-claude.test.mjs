import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, unwatchFile, watchFile, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { installStandIn } from "./stand-in-claude.mjs";

const SESSION = "0199a2f3-0000-4000-8000-000000000001";
const only = { skip: process.platform === "win32", timeout: 30_000 };

/** One program for every test: macOS looks into each new one as it first starts. */
const programHome = realpathSync(mkdtempSync(path.join(tmpdir(), "stand-in-program-")));
after(() => rmSync(programHome, { recursive: true, force: true }));
const claude = only.skip ? "" : path.join(installStandIn(programHome), "claude");

test("a link in the walker's home never lets the person's own program be written over", only, (context) => {
  const outside = realpathSync(mkdtempSync(path.join(tmpdir(), "stand-in-outside-")));
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), "stand-in-")));
  const linked = realpathSync(mkdtempSync(path.join(tmpdir(), "stand-in-")));
  context.after(() => [outside, home, linked].forEach((folder) => rmSync(folder, { recursive: true, force: true })));
  const own = path.join(outside, "claude");
  writeFileSync(own, "the person's own");
  mkdirSync(path.join(home, ".local/bin"), { recursive: true });
  for (const name of [".local/bin/claude", ".zprofile"]) symlinkSync(own, path.join(home, name));
  installStandIn(home);
  assert.equal(readFileSync(own, "utf8"), "the person's own");
  assert.match(readFileSync(path.join(home, ".local/bin/claude"), "utf8"), /stand-in-claude/);

  mkdirSync(path.join(linked, ".local"));
  symlinkSync(outside, path.join(linked, ".local/bin"));
  assert.throws(() => installStandIn(linked), /leads out of the walker's home/);
  assert.equal(readFileSync(own, "utf8"), "the person's own");
});

/** A home with the stand-in, and hooks that write down what they are told; a request is answered with `decision`. */
function walkerHome(context, decision = "allow") {
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), "stand-in-")));
  context.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(path.join(home, "work"));
  const told = path.join(home, "told");
  const answer = JSON.stringify({ hookSpecificOutput: { decision: { behavior: decision } } });
  const script = `line=$(cat); printf '%s\\n' "$line" >> '${told}'`;
  const hook = (event) => [{ hooks: [{ command: "/bin/sh", args: ["-c", event === "PermissionRequest" ? `${script}; echo '${answer}'` : script] }] }];
  const events = ["SessionStart", "UserPromptSubmit", "MessageDisplay", "PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest", "Stop", "Interrupt"];
  writeFileSync(path.join(home, "settings.json"), JSON.stringify({ hooks: Object.fromEntries(events.map((event) => [event, hook(event)])) }));
  const env = { PATH: process.env.PATH, HOME: home };
  // Whole lines alone: the shell makes the file before it writes the line.
  const heard = () => (existsSync(told) ? readFileSync(told, "utf8").split("\n").slice(0, -1).map((line) => JSON.parse(line)) : []);
  context.after(() => unwatchFile(told));
  const until = (event, count = 1) => new Promise((resolve) => {
    const look = () => {
      if (heard().filter((one) => one.hook_event_name === event).length < count) return;
      unwatchFile(told, look);
      resolve(heard());
    };
    watchFile(told, { interval: 10 }, look);
    look();
  });
  const open = (...args) => {
    const running = spawn(claude, [`--settings=${path.join(home, "settings.json")}`, ...args], { cwd: path.join(home, "work"), env, stdio: ["pipe", "ignore", "inherit"] });
    context.after(() => running.kill());
    return { pid: running.pid, send: (text) => running.stdin.write(`\x1b[200~${text}\x1b[201~\r`), press: (key) => running.stdin.write(key), end: () => running.stdin.end() };
  };
  return { home, env, open, until, heard };
}

for (const [decision, isWritten] of [["allow", true], ["deny", false]]) {
  test(`a request answered with ${decision} ${isWritten ? "writes the page" : "writes nothing"}`, only, async (context) => {
    const { home, open, until } = walkerHome(context, decision);
    const talk = open("--session-id", SESSION);
    await until("SessionStart");
    talk.send("WRITE wiki/a.md");
    const told = await until("Stop");
    assert.equal(existsSync(path.join(home, "work/wiki/a.md")), isWritten);
    assert.ok(!told.some(({ hook_event_name }) => hook_event_name === "PostToolUseFailure"), "a call the person refused never ran, so it did not fail");
    assert.equal(told.at(-1).last_assistant_message, isWritten ? "Wrote it." : "Did not write it.");
    talk.end();
  });
}

test("Escape stops a slow answer, and the conversation goes on under its name from its file", only, async (context) => {
  const { open, until, heard } = walkerHome(context);
  const first = open("--session-id", SESSION);
  await until("SessionStart");
  first.send("SLOW");
  await until("MessageDisplay");
  first.press("\x1b");
  await until("Interrupt");
  first.end();
  const again = open("--resume", SESSION);
  const opened = (await until("SessionStart", 2)).at(-1);
  assert.equal(opened.source, "resume");
  assert.ok(!heard().some((told) => told.hook_event_name === "Stop"));
  again.end();
  const kept = readFileSync(opened.transcript_path, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(kept.map(({ type }) => type), ["user", "assistant", "user"]);
  assert.deepEqual(kept.map(({ parentUuid }) => parentUuid), [null, kept[0].uuid, kept[1].uuid]);
});

test("it runs from where Claude Code keeps its program, so Work takes it for one", only, async (context) => {
  const { open, until } = walkerHome(context);
  const talk = open("--session-id", SESSION);
  await until("SessionStart");
  const executable = process.platform === "linux"
    ? readlinkSync(`/proc/${talk.pid}/exe`)
    : spawnSync("ps", ["-o", "comm=", "-p", String(talk.pid)], { encoding: "utf8" }).stdout.trim();
  assert.match(executable, /\/claude\/versions\/2\.1\.358$/);
  talk.end();
});

test("it says who is signed in, and refuses to go on with a conversation it never had", only, (context) => {
  const { env } = walkerHome(context);
  const ask = (...args) => spawnSync(claude, args, { env, encoding: "utf8" });
  assert.equal(ask("--version").stdout, "2.1.358 (Claude Code)\n");
  assert.equal(JSON.parse(ask("auth", "status").stdout).loggedIn, true);
  assert.equal(ask("--resume", SESSION).status, 1);
});
