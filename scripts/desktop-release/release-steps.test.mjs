import assert from "node:assert/strict";
import test from "node:test";

import { drive, nextStep } from "./release-steps.mjs";

const HEAD = "a".repeat(40);
const OTHER = "b".repeat(40);
const TAG = "v1.2.3";
const URL = "https://github.test/run/7";

const facts = (overrides = {}) => ({
  repo: "o/r", ref: "chore/v1.2.3", tag: TAG, mainSha: "f".repeat(40), commit: HEAD, branchHead: HEAD, tagCommit: null,
  pull: { number: 9, state: "OPEN", headSha: HEAD }, release: null, run: null, environmentId: null, factsPull: null, ...overrides,
});
const merged = { pull: { number: 9, state: "MERGED", headSha: HEAD }, branchHead: null };
const tagged = { ...merged, tagCommit: HEAD };
const going = { databaseId: 7, status: "in_progress", conclusion: null, url: URL };
const ended = (conclusion) => ({ ...going, status: "completed", conclusion });
const published = { ...tagged, release: "published", run: ended("success") };

test("each state of a release leads to its one next step", () => {
  const table = [
    ["an unasked branch", {}, {}, "check"],
    ["a branch nothing refuses yet", {}, { checked: HEAD }, "prepare"],
    ["a prepared branch", {}, { checked: HEAD, prepared: HEAD }, "land"],
    ["a branch that moved after it was prepared", { commit: OTHER, branchHead: OTHER, pull: { number: 9, state: "OPEN", headSha: OTHER } }, { checked: OTHER, prepared: HEAD }, "prepare"],
    ["a merged branch without a tag", merged, {}, "prove"],
    ["a merged branch the release would admit", merged, { proved: HEAD }, "tag"],
    ["a new tag", tagged, {}, "admit"],
    ["an admitted tag this process prepared nothing of", tagged, { admitted: HEAD }, "prepare"],
    ["an admitted and prepared tag", tagged, { admitted: HEAD, prepared: HEAD }, "dispatch"],
    ["a run that is going", { ...tagged, run: going }, {}, "watch"],
    ["a published release whose run has jobs left", { ...published, run: going }, {}, "watch"],
    ["a published release /download does not name", published, {}, "openFacts"],
    ["an open pull request of the facts", { ...published, factsPull: { number: 10, state: "OPEN" } }, {}, "landFacts"],
    ["landed facts", { ...published, factsPull: { number: 10, state: "MERGED" } }, {}, "audit"],
    ["facts that match already", published, { factsCurrent: true }, "audit"],
  ];
  for (const [state, given, done, step] of table) assert.equal(nextStep(facts(given), done).step, step, state);
});

test("the merge that holds the prepared files takes the tag, and is not prepared a second time", () => {
  const atMerge = { commit: OTHER, pull: { number: 9, state: "MERGED", headSha: HEAD, mergeSha: OTHER }, branchHead: HEAD };
  assert.equal(nextStep(facts(atMerge), { prepared: HEAD }).step, "prove", "a branch that still ends at its merged head has not moved");
  assert.equal(nextStep(facts({ ...atMerge, tagCommit: OTHER }), { prepared: HEAD, admitted: OTHER }).step, "dispatch");
  assert.equal(nextStep(facts({ ...tagged, pull: atMerge.pull }), { prepared: OTHER, admitted: HEAD }).step, "prepare");
});

test("a step names the ref it prepares: the branch before the landing, the tag after it", () => {
  assert.equal(nextStep(facts(), { checked: HEAD }).ref, "chore/v1.2.3");
  assert.equal(nextStep(facts(tagged), { admitted: HEAD }).ref, TAG);
  const moved = nextStep(facts({ commit: OTHER, pull: { number: 9, state: "OPEN", headSha: OTHER } }), { checked: OTHER, prepared: HEAD });
  assert.match(moved.why, /moved from the prepared aaaaaaaaaaaa to bbbbbbbbbbbb, which nothing checked/);
});

test("a state no step may go on from stops with its reason, and with exit 1", () => {
  const table = [
    [{ commit: null, branchHead: null, pull: null }, /no branch chore\/v1\.2\.3/],
    [{ ref: "", commit: null, pull: null }, /no tag v1\.2\.3/],
    [{ pull: null }, /no open pull request to land/],
    [{ pull: { number: 9, state: "CLOSED", headSha: HEAD } }, /no open pull request to land/],
    [{ ...merged, branchHead: OTHER }, /moved to bbbbbbbbbbbb after #9 merged/],
    [{ tagCommit: OTHER }, /already names b{40}, not a{40}\. A pushed tag is never moved or deleted/],
    [{ ...tagged, run: ended("failure") }, /ended failure[\s\S]*gh run rerun 7 --repo o\/r --failed/],
    [{ ...tagged, run: ended("success") }, /is green, but GitHub shows no published release/],
    [{ ...tagged, release: "draft" }, /A draft release already holds v1\.2\.3, and no run made it/],
    [{ ...published, run: ended("failure") }, /is public already/],
    [{ tagCommit: HEAD }, /#9 is not merged[\s\S]*pnpm pr:land 9/],
    [{ ...published, factsPull: { number: 10, state: "CLOSED" } }, /#10, .* was closed and not merged/],
  ];
  for (const [given, reason] of table) {
    const next = nextStep(facts(given), { checked: HEAD, prepared: HEAD });
    assert.deepEqual([next.step, next.ok], ["stop", false], String(reason));
    assert.match(next.say, reason);
  }
});

test("a pull request GitHub shows at another head than the prepared one is not landed", () => {
  const next = nextStep(facts({ pull: { number: 9, state: "OPEN", headSha: OTHER } }), { checked: HEAD, prepared: HEAD });
  assert.deepEqual([next.step, next.ok], ["stop", false]);
});

test("a run that waits for its reviewer ends the command well, with what to check and the exact approval", () => {
  const next = nextStep(facts({ ...tagged, release: "draft", run: { ...going, status: "waiting" }, environmentId: 77 }));
  assert.deepEqual([next.step, next.ok], ["stop", true]);
  assert.match(next.say, /never approves/);
  assert.match(next.say, /gh api -X POST "repos\/o\/r\/actions\/runs\/7\/pending_deployments"/);
  assert.match(next.say, /environment_ids\[\]=77/);
  assert.match(next.say, /pnpm desktop:release -- --tag=v1\.2\.3/);
});

test("a step whose result GitHub does not show yet is not done a second time", () => {
  let landings = 0;
  const ended = drive({
    read: () => facts(),
    steps: { check: () => null, prepare: () => null, land: () => void (landings += 1) },
    log: () => {},
  });
  assert.equal(landings, 1);
  assert.match(ended.say, /does not show yet what the last step did/);
});

test("a refused step is not taken as answered, and its reason ends the command", () => {
  const ended = drive({ read: () => facts(), steps: { check: () => ({ stop: "the version files differ" }) }, log: () => {} });
  assert.deepEqual([ended.ok, ended.say], [false, "the version files differ"]);
});
