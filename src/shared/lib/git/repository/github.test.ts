import { afterEach, expect, test, vi } from "vitest";

const reply = vi.hoisted(() => ({ current: undefined as unknown, asked: [] as unknown[] }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<object>()),
  invoke: async (name: string, input: unknown) => {
    reply.asked.push([name, input]);
    if (reply.current instanceof Error) throw { code: reply.current.message, class: "outside", retry: { kind: "never" } };
    return reply.current;
  },
}));

const { askGithubDeployment, askGithubRun, askGithubRuns, githubPlace } = await import("./github");

afterEach(() => { reply.asked = []; });

test("an answer and each reason for none reach the screen as Rust gave them", async () => {
  reply.current = { kind: "answered", ok: { jobs: [] } };
  expect(await askGithubRun("/repo", "12")).toEqual({ ok: { jobs: [] } });
  expect(reply.asked).toEqual([["git_github_run", { vaultPath: "/repo", runId: "12", again: false }]]);
  reply.current = { kind: "failed", why: { kind: "limited", resetsAt: null } };
  expect(await askGithubRuns("/repo")).toEqual({ kind: "limited", resetsAt: null });
});

test("a call that ended without an answer is never told as one", async () => {
  reply.current = new Error("deadline-passed");
  expect(await askGithubRuns("/repo")).toEqual({ kind: "unreachable" });
  reply.current = new Error("atlas-defect");
  expect(await askGithubDeployment("/repo", "7")).toEqual({ kind: "unreadable" });
});

test("the website asks nothing", async () => {
  expect(await githubPlace("/repo")).toBeNull();
  expect(reply.asked).toEqual([]);
});
