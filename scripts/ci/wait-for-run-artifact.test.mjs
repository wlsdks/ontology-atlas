import assert from "node:assert/strict";
import test from "node:test";

import { githubFetchJson, waitForRunArtifact, WaitFailure } from "./wait-for-run-artifact.mjs";

const RUN = "/repos/owner/name/actions/runs/7";
const ARTIFACTS = `${RUN}/artifacts?name=mcp-program&per_page=100`;
const JOBS = `${RUN}/jobs?filter=latest&per_page=100`;

/**
 * A fake GitHub whose answers advance one poll at a time, and a clock that a sleep moves forward, so
 * a wait of minutes runs in microseconds and counts its polls.
 *
 * @param {Array<{ artifacts?: Array<string | { name: string, expired: boolean }>, builder?: { status: string, conclusion?: string | null } | null, siblings?: Array<{ name: string, status: string, conclusion?: string | null }>, error?: Error }>} polls
 */
function world(polls) {
  let clock = 0;
  let poll = 0;
  const sleeps = [];
  const answer = () => polls[Math.min(poll, polls.length - 1)];
  const fetchJson = async (path) => {
    const current = answer();
    if (current.error) throw current.error;
    if (path === ARTIFACTS) {
      return { artifacts: (current.artifacts ?? []).map((entry) => (typeof entry === "string" ? { name: entry, expired: false } : entry)) };
    }
    if (path === JOBS) {
      const builder = current.builder === null ? [] : [{ name: "MCP program", ...(current.builder ?? { status: "in_progress" }) }];
      return { jobs: [...(current.siblings ?? []), ...builder] };
    }
    throw new Error(`unexpected request ${path}`);
  };
  const sleep = async (ms) => {
    sleeps.push(ms);
    clock += ms;
    poll += 1;
  };
  const wait = (timeoutMs = 15 * 60_000) =>
    waitForRunArtifact({ repo: "owner/name", runId: "7", artifact: "mcp-program", job: "MCP program", timeoutMs, fetchJson, now: () => clock, sleep });
  return { wait, sleeps };
}

test("returns as soon as the artifact is listed on the run, while its builder still runs", async () => {
  const { wait, sleeps } = world([{}, {}, { artifacts: ["mcp-program"] }]);
  assert.deepEqual(await wait(), { via: "artifact" });
  assert.equal(sleeps.length, 2);
});

test("returns when the builder passed, leaving a missing artifact for the download to refuse", async () => {
  const { wait } = world([{}, { builder: { status: "completed", conclusion: "success" } }]);
  assert.deepEqual(await wait(), { via: "job" });
});

test("fails on the first poll that sees the builder fail or be cancelled, never at the deadline", async () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "skipped"]) {
    const { wait, sleeps } = world([{}, { builder: { status: "completed", conclusion } }]);
    await assert.rejects(wait(), (error) => error instanceof WaitFailure && error.message.includes(`concluded ${conclusion}`));
    assert.equal(sleeps.length, 1, `${conclusion} was noticed on the second poll`);
  }
});

test("fails at the deadline when nothing arrives", async () => {
  const { wait, sleeps } = world([{}]);
  await assert.rejects(wait(60_000), /did not arrive within 1 minutes/);
  assert.equal(sleeps.length, 12);
});

test("fails within a minute when the run has no job of the builder's name", async () => {
  const { wait, sleeps } = world([{ builder: null }]);
  await assert.rejects(wait(), /has no job named MCP program/);
  assert.equal(sleeps.length, 12);
});

test("rides out a few unreadable answers but gives up on a run of them", async () => {
  const flaky = new Error("socket hang up");
  const recovered = world([{ error: flaky }, { error: flaky }, { artifacts: ["mcp-program"] }]);
  assert.deepEqual(await recovered.wait(), { via: "artifact" });
  const broken = world([{ error: flaky }]);
  await assert.rejects(broken.wait(), /did not answer 5 times in a row/);
});

test("stops at once when GitHub refuses the token, since no retry changes the answer", async () => {
  const refuse = githubFetchJson({ token: "t", fetchImpl: async () => respond(403) });
  const sleeps = [];
  const wait = () =>
    waitForRunArtifact({
      repo: "owner/name", runId: "7", artifact: "mcp-program", job: "MCP program", timeoutMs: 60_000,
      fetchJson: refuse, now: () => 0, sleep: async (ms) => { sleeps.push(ms); },
    });
  await assert.rejects(wait(), /answered 403/);
  assert.equal(sleeps.length, 0);
});

test("retries a rate limit and a server error rather than calling them permanent", async () => {
  for (const status of [429, 502]) {
    const read = githubFetchJson({ token: "t", fetchImpl: async () => respond(status) });
    await assert.rejects(read("/x"), (error) => error.permanent === false);
  }
});

test("waits on past a failed sibling job whose name starts with the builder's", async () => {
  const sizeCheck = { name: "MCP program size", status: "completed", conclusion: "failure" };
  const { wait, sleeps } = world([{ siblings: [sizeCheck] }, { siblings: [sizeCheck] }, { siblings: [sizeCheck], artifacts: ["mcp-program"] }]);
  assert.deepEqual(await wait(), { via: "artifact" });
  assert.equal(sleeps.length, 2);
});

test("waits on past an expired artifact of the same name", async () => {
  const expired = { name: "mcp-program", expired: true };
  const { wait, sleeps } = world([{ artifacts: [expired] }, { artifacts: [expired, "mcp-program"] }]);
  assert.deepEqual(await wait(), { via: "artifact" });
  assert.equal(sleeps.length, 1);
});

/** A response as `fetch` returns it, with the headers GitHub sends on a rate limit. */
const respond = (status, headers = {}, body = {}) => ({
  ok: status < 400,
  status,
  headers: new Headers(headers),
  json: async () => body,
});

test("sleeps out a rate-limited 403 until its reset or retry-after, then reads the run again", async () => {
  for (const [headers, expectedPauseMs] of [
    [{ "retry-after": "40" }, 40_000],
    [{ "x-ratelimit-remaining": "0", "x-ratelimit-reset": "90" }, 90_000],
  ]) {
    let clock = 0;
    const sleeps = [];
    const answers = [respond(403, headers), respond(200, {}, { artifacts: [{ name: "mcp-program", expired: false }] })];
    const fetchJson = githubFetchJson({ token: "t", now: () => clock, fetchImpl: async () => answers.shift() });
    const result = await waitForRunArtifact({
      repo: "owner/name", runId: "7", artifact: "mcp-program", job: "MCP program", timeoutMs: 15 * 60_000,
      fetchJson, now: () => clock, sleep: async (ms) => { sleeps.push(ms); clock += ms; },
    });
    assert.deepEqual(result, { via: "artifact" });
    assert.deepEqual(sleeps, [expectedPauseMs]);
  }
});

test("fails at once when the rate limit resets after the deadline", async () => {
  const fetchJson = githubFetchJson({ token: "t", now: () => 0, fetchImpl: async () => respond(403, { "retry-after": "3600" }) });
  const sleeps = [];
  await assert.rejects(
    waitForRunArtifact({
      repo: "owner/name", runId: "7", artifact: "mcp-program", job: "MCP program", timeoutMs: 15 * 60_000,
      fetchJson, now: () => 0, sleep: async (ms) => { sleeps.push(ms); },
    }),
    /rate limit outlasts the 15-minute wait/,
  );
  assert.equal(sleeps.length, 0);
});
