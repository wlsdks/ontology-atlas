import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import { STEPS, lost, parseKey, parseWalkStep } from "./drive.mjs";
import { countRuns, cpuSeconds } from "./idle.mjs";
import { CONTROL_LIST, SCREEN_STATE, SCROLL_DOWN, STILLNESS, findControl, shownText } from "./page.mjs";
import { buildInTurn, bundleEnvironment, parseWalkArgs, programPath, systemLocale, walkConfig } from "./walk.mjs";

test("a step keeps every colon after its name, so a selector and a script pass whole", () => {
  assert.deepEqual(parseWalkStep("click:css=nav a:last-child"), { name: "click", argument: "css=nav a:last-child" });
  assert.deepEqual(parseWalkStep("settle"), { name: "settle", argument: "" });
  assert.throws(() => parseWalkStep("clik:Save"), /no step "clik"; the steps are click/);
});

test("a key names its modifiers, and an unknown one says what there is", () => {
  assert.deepEqual(parseKey("Meta+k"), { chars: "k", code: 40, flags: 1 << 20 });
  assert.deepEqual(parseKey("Escape"), { chars: "\x1b", code: 53, flags: 0 });
  assert.throws(() => parseKey("Cmd+k"), /no modifier Cmd/);
  assert.throws(() => parseKey("Return"), /no key Return/);
  assert.throws(() => parseKey("Meta+v"), /clipboard belongs to the person/);
});

test("a return reports only what it lost", () => {
  const left = { place: "/ko/git", typed: ["half a mess"], scrolled: ["steps:300"] };
  assert.deepEqual(lost(left, { ...left, scrolled: [] }), { scrolled: { was: ["steps:300"], is: [] } });
  assert.deepEqual(lost(left, structuredClone(left)), {});
});

test("a window goes only where the driver can put it", async () => {
  await assert.rejects(async () => STEPS.window(null, "gone"), /window:gone: use shown, covered, minimised/);
});

test("every question to the page is a function body that parses", () => {
  for (const body of [findControl("Save"), findControl("css=nav a[href='/']"), shownText(10), CONTROL_LIST, SCREEN_STATE, SCROLL_DOWN, STILLNESS]) {
    assert.doesNotThrow(() => new Function(body));
  }
});

test("a build takes its turn among the heavy steps, and one that has it does not wait again", () => {
  const lockf = () => true;
  const inTurn = buildInTurn(["build", "--dir=/a b/it's"], {}, { lockf });
  assert.deepEqual(inTurn.slice(1, 5), ["run", "--name", "walk build", "--"]);
  assert.match(inTurn[5], /walk\.mjs' 'build' '--dir=\/a b\/it'\\''s'$/);
  assert.equal(buildInTurn(["build"], { ATLAS_HEAVY_LOCK_HELD: "1" }, { lockf }), null);
  assert.equal(buildInTurn(["build"], {}, { lockf: () => false }), null);
});

test("a walker's name cannot leave the folder of walkers", () => {
  assert.equal(parseWalkArgs(["--", "start", "first-pass"]).walker, "first-pass");
  assert.throws(() => parseWalkArgs(["start", "../other"]), /needs a walker's name/);
  assert.throws(() => parseWalkArgs(["build", "--reff=x"]), /unknown argument/);
});

test("the hidden app has its own identity and a window that never shows or takes focus", () => {
  const config = walkConfig({ app: { windows: [{ label: "main", width: 1440, minWidth: 1040 }] } });
  assert.equal(config.identifier, "dev.jinan.ontology-atlas.walk");
  assert.equal(config.bundle.macOS.files, null, "it carries no helper that could press an app");
  const [window] = config.app.windows;
  assert.equal(window.minWidth, 1040);
  assert.equal(window.visible, false);
  assert.equal(window.focus, false);
});

test("one line of Git's log is counted by its subcommand, whatever options stand before it", () => {
  const log = "-c\tcore.fsmonitor=false\t--no-optional-locks\tstatus\t-z\n-C\t/repo\trev-parse\tHEAD\nstatus\n";
  assert.deepEqual(countRuns(log), { status: 2, "rev-parse": 1 });
});

test("a time of ps is read as seconds, hours and days too", () => {
  assert.equal(cpuSeconds("1:02.50"), 62.5);
  assert.equal(cpuSeconds("2:00:01"), 7201);
  assert.equal(cpuSeconds("1-00:00:01"), 86_401);
});

test("the hidden app starts with the settings macOS gives the app a person opens", { skip: process.platform !== "darwin" }, () => {
  assert.equal(bundleEnvironment(path.join(import.meta.dirname, "../../src-tauri/Info.plist")).MallocLargeCache, "0");
});

test("the app is given a language as macOS names it", () => {
  assert.deepEqual(["ko", "en", "ja", "zh"].map(systemLocale), ["ko_KR.UTF-8", "en_US.UTF-8", "ja_JP.UTF-8", "zh_CN.UTF-8"]);
});

test("the stand-in is found before an agent the person installed", () => {
  assert.equal(programPath({ standIn: "/home/bin" }), "/home/bin:/usr/bin:/bin:/usr/sbin:/sbin");
  assert.equal(programPath({ countGit: "/control/bin", standIn: undefined }), "/control/bin:/usr/bin:/bin:/usr/sbin:/sbin");
});
