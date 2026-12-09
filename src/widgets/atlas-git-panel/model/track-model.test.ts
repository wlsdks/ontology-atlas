import { describe, expect, it } from "vitest";

import { buildTrackModel, markRun, type TrackInput } from "./track-model";

const base: TrackInput = {
  pendingCount: 3,
  ahead: 1,
  behind: 1,
  historyCount: 10,
  historyHasMore: true,
  remoteState: "tracking",
  remoteBusy: null,
  committing: false,
  operation: null,
  checked: true,
};

describe("buildTrackModel", () => {
  it("draws three stations with their counts and shapes: hollow edits, half commits, diamond incoming", () => {
    const model = buildTrackModel(base);
    expect(model.stations.pending).toMatchObject({ count: 3, shape: "hollow", zero: false });
    expect(model.stations.unpushed).toMatchObject({ count: 1, shape: "half", atLeast: false });
    expect(model.stations.remote).toMatchObject({ count: 1, shape: "diamond" });
  });

  it("with nothing committed to send, numbers Pull first: a fast-forward, then commit the edits and Push", () => {
    const model = buildTrackModel({ ...base, ahead: 0 });
    expect([model.pull?.order, model.commit.order, model.push?.order]).toEqual([1, 2, 3]);
  });

  it("draws no order when commits wait on both sides, since Pull then merges and the order is the user's call", () => {
    for (const pendingCount of [0, 3]) {
      const model = buildTrackModel({ ...base, pendingCount });
      expect([model.commit.order, model.pull?.order, model.push?.order]).toEqual([null, null, null]);
      // git still refuses the push until the remote's commits are here.
      expect(model.pushCaption).toBe("push-after-pull");
    }
  });

  it("draws no order for a lone Pull with nothing edited and nothing to send", () => {
    const model = buildTrackModel({ ...base, ahead: 0, pendingCount: 0 });
    expect([model.commit.order, model.pull?.order, model.push?.order]).toEqual([null, null, null]);
  });

  it("draws no order when the remote is not ahead", () => {
    const model = buildTrackModel({ ...base, behind: 0 });
    expect([model.commit.order, model.pull?.order, model.push?.order]).toEqual([null, null, null]);
    expect(model.pushCaption).toBeNull();
    // A zero count may be stale: Pull stays pressable so pressing can find out.
    expect(model.pull?.inactive).toBe(false);
  });

  it("a clean folder keeps every press, Commit inactive, with zero stations and the same plate", () => {
    const model = buildTrackModel({ ...base, pendingCount: 0, ahead: 0, behind: 0 });
    expect(model.clean).toBe(true);
    expect(model.stations.pending.zero && model.stations.unpushed.zero && model.stations.remote?.zero).toBe(true);
    expect(model.commit).toMatchObject({ inactive: true, inactiveWhy: "nothing-edited" });
    expect(model.push).toMatchObject({ inactive: false, inactiveWhy: null });
    expect(model.pull).toMatchObject({ inactive: false, inactiveWhy: null });
    expect(model.plate).toBe("same");
    expect(model.pushCaption).toBeNull();
  });

  it("edits alone keep Push pressable, since it opens the commit confirm first", () => {
    const model = buildTrackModel({ ...base, ahead: 0, behind: 0 });
    expect(model.push?.inactive).toBe(false);
  });

  it("while Pull runs, every other write waits, the order steps back and a diamond travels in", () => {
    const model = buildTrackModel({ ...base, remoteBusy: "pull" });
    expect(model.pull).toMatchObject({ busy: true, inactive: false });
    expect(model.commit.inactiveWhy).toBe("busy");
    expect(model.push?.inactiveWhy).toBe("busy");
    expect([model.commit.order, model.pull?.order, model.push?.order]).toEqual([null, null, null]);
    expect(model.packet).toBe("inbound");
    expect(model.plate).toBe("pulling");
  });

  it("a push carries a half mark out; a fetch moves nothing and the plate says it is checking", () => {
    expect(buildTrackModel({ ...base, remoteBusy: "push" }).packet).toBe("outbound");
    const fetching = buildTrackModel({ ...base, remoteBusy: "fetch" });
    expect(fetching.packet).toBeNull();
    expect(fetching.plate).toBe("checking");
  });

  it("a running commit is busy itself and holds the remote presses", () => {
    const model = buildTrackModel({ ...base, committing: true });
    expect(model.commit).toMatchObject({ busy: true, inactive: false });
    expect(model.pull?.inactiveWhy).toBe("busy");
  });

  it("without a remote: no Pull, no Push, no remote station, and every read commit is only here", () => {
    const model = buildTrackModel({ ...base, ahead: null, behind: null, remoteState: "no-remote" });
    expect(model.pull).toBeNull();
    expect(model.push).toBeNull();
    expect(model.stations.remote).toBeNull();
    expect(model.stations.unpushed).toMatchObject({ count: 10, atLeast: true });
    expect(model.plate).toBe("no-remote");
  });

  it("a saved origin never sent to offers the first send and nothing to pull", () => {
    const model = buildTrackModel({ ...base, ahead: null, behind: null, remoteState: "never-sent" });
    expect(model.push?.inactive).toBe(false);
    expect(model.pushCaption).toBe("first-send");
    expect(model.pull).toBeNull();
    expect(model.plate).toBe("never-sent");
  });

  it("detached and unknown offer no send; the plate states the fact", () => {
    for (const remoteState of ["detached", "unknown"] as const) {
      const model = buildTrackModel({ ...base, ahead: null, behind: null, remoteState });
      expect(model.push).toBeNull();
      expect(model.pull).toBeNull();
      expect(model.plate).toBe(remoteState);
    }
  });

  it("claims no commits only here where a remote exists without an upstream", () => {
    for (const remoteState of ["never-sent", "detached", "unknown"] as const) {
      const model = buildTrackModel({ ...base, ahead: null, behind: null, remoteState });
      expect(model.stations.unpushed).toMatchObject({ count: null, atLeast: false, zero: false });
    }
  });

  it("says nothing about the remote when a tracked branch's counts could not be read", () => {
    for (const counts of [{ ahead: null, behind: 0 }, { ahead: 0, behind: null }, { ahead: null, behind: null }]) {
      const model = buildTrackModel({ ...base, ...counts });
      expect(model.plate).toBe("counts-unknown");
      expect(model.plateStale).toBe(false);
      expect([model.commit.order, model.pull?.order, model.push?.order]).toEqual([null, null, null]);
    }
  });

  it("words the counts as of the last check until a Fetch runs this session", () => {
    expect(buildTrackModel({ ...base, ahead: 0, behind: 0, checked: false })).toMatchObject({ plate: "same", plateStale: true });
    expect(buildTrackModel({ ...base, checked: false })).toMatchObject({ plate: "send-receive", plateStale: true });
    expect(buildTrackModel({ ...base, ahead: 0, behind: 0 })).toMatchObject({ plate: "same", plateStale: false });
  });

  it("holds Commit, Pull and Push while a merge or rebase is unfinished, and the plate says which", () => {
    for (const operation of ["merge", "rebase"] as const) {
      const model = buildTrackModel({ ...base, ahead: 0, operation });
      const reason = `${operation}-in-progress`;
      expect(model.commit).toMatchObject({ inactive: true, inactiveWhy: reason, order: null });
      expect(model.pull).toMatchObject({ inactive: true, inactiveWhy: reason, order: null });
      expect(model.push).toMatchObject({ inactive: true, inactiveWhy: reason, order: null });
      expect(model.plate).toBe(reason);
    }
  });
});

describe("markRun", () => {
  it("draws one mark per item up to the cap and folds the rest into a count", () => {
    expect(markRun(3, 6)).toEqual({ shown: 3, overflow: 0 });
    expect(markRun(9, 6)).toEqual({ shown: 6, overflow: 3 });
    expect(markRun(4, 3)).toEqual({ shown: 3, overflow: 1 });
  });

  it("draws no counted mark for zero or an unknown count", () => {
    expect(markRun(0, 6)).toEqual({ shown: 0, overflow: 0 });
    expect(markRun(null, 6)).toEqual({ shown: 0, overflow: 0 });
  });
});
