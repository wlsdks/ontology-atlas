import { describe, expect, it } from "vitest";

import { describeRemoteState } from "@/widgets/atlas-git-panel";

import { readSyncBar, type SyncBarInput } from "./sync-bar";

const TRACKING: SyncBarInput["status"] = {
  initialized: true,
  repoRoot: "/repo",
  branch: "main",
  upstream: "origin/main",
  changedCount: 0,
  ahead: 0,
  behind: 0,
  stagedOutsideVault: [],
  hasOrigin: true,
};
const NO_UPSTREAM = { upstream: null, ahead: null, behind: null };

function bar(status: Partial<SyncBarInput["status"]> = {}, rest: Partial<SyncBarInput> = {}) {
  const full = { ...TRACKING, ...status };
  const read = readSyncBar({ status: full, remoteState: describeRemoteState(full), changedFiles: 3, lastFetchMs: 1, running: null, ...rest });
  const words = read.presses && (["fetch", "pull", "push"] as const).map((kind) => read.presses![kind].waits ?? (read.presses![kind].calls ? "calls" : "acts"));
  return { facts: read.facts.map((fact) => ("count" in fact ? `${fact.kind} ${fact.count}` : fact.kind)), presses: words };
}

describe("readSyncBar", () => {
  it("at rest says nothing, or that all is committed, and only Fetch acts", () => {
    expect(bar()).toEqual({ facts: [], presses: ["acts", "nothing-to-pull", "nothing-to-push"] });
    expect(bar({}, { changedFiles: 0 }).facts).toEqual(["clean"]);
    // Not counted yet is not "nothing to commit".
    expect(bar({}, { changedFiles: null }).facts).toEqual([]);
  });

  it("names each count and calls the press that answers it", () => {
    expect(bar({ ahead: 99 })).toEqual({ facts: ["to-push 99"], presses: ["acts", "nothing-to-pull", "calls"] });
    expect(bar({ behind: 2 })).toEqual({ facts: ["to-pull 2"], presses: ["acts", "calls", "pull-first"] });
    expect(bar({ ahead: 104, behind: 1221 })).toEqual({ facts: ["to-pull 1221", "to-push 104"], presses: ["acts", "calls", "pull-first"] });
  });

  it("calls Pull when the remote refused a commit for others that no fetch has brought yet", () => {
    expect(bar({ ahead: 1 }, { remoteAhead: true })).toEqual({ facts: ["to-push 1"], presses: ["acts", "calls", "pull-first"] });
    expect(bar({ ahead: 1 }, { remoteAhead: true, running: "pull" }).presses).toEqual(["running", "running", "running"]);
  });

  it("holds back a push that would send what a commit has not said yet, and gives no reason where none would go", () => {
    for (const commit of ["running", "unnamed"] as const) {
      expect(bar({ ahead: 1 }, { commit }).presses).toEqual(["acts", "nothing-to-pull", commit]);
      expect(bar(NO_UPSTREAM, { commit }).presses).toEqual(["acts", "never-sent", commit]);
      expect(bar({}, { commit }).presses).toEqual(["acts", "nothing-to-pull", "nothing-to-push"]);
    }
  });

  it("invents no count Git could not read, and lets the press find out", () => {
    expect(bar({ ahead: null, behind: null })).toEqual({ facts: [], presses: ["acts", "acts", "acts"] });
  });

  it("calls Fetch only when no fetch is on record, never when that is not known", () => {
    expect(bar({}, { lastFetchMs: null }).presses?.[0]).toBe("calls");
    expect(bar({}, { lastFetchMs: undefined }).presses?.[0]).toBe("acts");
  });

  it("offers the first send for a branch the remote has never seen", () => {
    expect(bar(NO_UPSTREAM)).toEqual({ facts: ["never-sent"], presses: ["acts", "never-sent", "calls"] });
  });

  it("without a remote has no presses, so the bar offers to connect one", () => {
    expect(bar({ ...NO_UPSTREAM, hasOrigin: false })).toEqual({ facts: ["no-remote"], presses: null });
  });

  it("claims nothing about a branch whose remote is not known", () => {
    expect(bar({ ...NO_UPSTREAM, hasOrigin: undefined })).toEqual({ facts: ["no-upstream"], presses: ["acts", "no-upstream", "no-upstream"] });
  });

  it("holds Pull and Push on no branch", () => {
    expect(bar({ ...NO_UPSTREAM, branch: "HEAD", detached: true })).toEqual({ facts: [], presses: ["acts", "detached", "detached"] });
  });

  it("a merge holds Pull and Push for its own reason, every other stopped act for the shared one", () => {
    expect(bar({ operation: "merge", ahead: 1 })).toEqual({ facts: ["stopped", "to-push 1"], presses: ["acts", "merging", "merging"] });
    for (const operation of ["rebase", "patches", "cherry-pick", "revert", "bisect"] as const) {
      expect(bar({ operation, ahead: 1 }).presses).toEqual(["acts", "stopped", "stopped"]);
    }
  });

  it("holds all three while one runs", () => {
    expect(bar({ ahead: 1 }, { running: "push" }).presses).toEqual(["running", "running", "running"]);
  });
});
