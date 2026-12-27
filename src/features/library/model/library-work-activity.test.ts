import { describe, expect, it } from "vitest";

import {
  EMPTY_LIBRARY_WORK_ACTIVITY,
  LIBRARY_WORK_EVENT_LIMIT,
  appendLibraryWorkReceipt,
  beginLibraryWork,
  clearLibraryWork,
  completeLibraryWork,
  agentStepResult,
  completedAgentReadEvent,
  libraryWorkEventFromAgentSnapshot,
  libraryWorkEventFromLocalSnapshot,
  libraryWorkTargetFromToolInput,
  localCompileWaitingEvent,
  observedWikiWriteEvents,
  successfulLocalWriteEvents,
  showLibraryWorkStrip,
  libraryWorkSince,
} from "./library-work-activity";

describe("Library work activity", () => {
  it('keeps current-question failures visible while preserving older failures only in the full trace', () => {
    const oldFailure = { id: 'old', kind: 'error' as const, phase: 'complete' as const, target: null, at: 1 };
    const currentFailure = { ...oldFailure, id: 'current', at: 3 };
    const history = { isActive: false, current: null, recent: [currentFailure, oldFailure] };
    expect(libraryWorkSince(history, 2).recent).toEqual([currentFailure]);
    expect(history.recent).toEqual([currentFailure, oldFailure]);
    expect(showLibraryWorkStrip(libraryWorkSince(history, 2), true)).toBe(true);
    expect(showLibraryWorkStrip(libraryWorkSince({ ...history, recent: [oldFailure] }, 2), true)).toBe(false);
    const active = { ...currentFailure, kind: 'read' as const, phase: 'active' as const };
    expect(libraryWorkSince({ ...history, isActive: true, current: active }, 2)).toMatchObject({ isActive: true, current: active });
  });

  it('hides completed receipts behind a current report while retaining active and error work', () => {
    const complete = { id: 'r', kind: 'read' as const, phase: 'complete' as const, target: null, at: 1 };
    const activity = { isActive: false, current: null, recent: [complete] };
    expect(showLibraryWorkStrip(activity, false)).toBe(true);
    expect(showLibraryWorkStrip(activity, true)).toBe(false);
    expect(showLibraryWorkStrip({ ...activity, recent: [{ ...complete, kind: 'write' }] }, true)).toBe(false);
    expect(showLibraryWorkStrip({ ...activity, isActive: true, current: { ...complete, phase: 'active' } }, true)).toBe(true);
    expect(showLibraryWorkStrip({ ...activity, isActive: true, current: { ...complete, kind: 'waiting', phase: 'active' } }, true)).toBe(true);
    expect(showLibraryWorkStrip({ ...activity, recent: [{ ...complete, kind: 'error' }] }, true)).toBe(true);
  });

  it("accepts only structured vault paths, never a sentence that happens to name one", () => {
    expect(libraryWorkTargetFromToolInput({ filePath: "/vault/sources/plan.pdf" }, "/vault")).toEqual({ kind: "source", ref: "sources/plan.pdf" });
    expect(libraryWorkTargetFromToolInput({ text: "read sources/plan.pdf" }, "/vault")).toBeNull();
    expect(libraryWorkTargetFromToolInput({ filePath: "/outside/sources/plan.pdf" }, "/vault")).toBeNull();
    expect(libraryWorkTargetFromToolInput({ server: "atlas-vault", tool: "read_source", arguments: { filePath: "sources/plan.pdf" } }, "/vault")).toEqual({ kind: "source", ref: "sources/plan.pdf" });
    expect(libraryWorkTargetFromToolInput({ arguments: { filePath: "sources/plan.pdf" } }, "/vault")).toBeNull();
  });

  it("keeps an agent's write provisional and a permission wait active", () => {
    expect(
      libraryWorkEventFromAgentSnapshot({ id: "p1", title: null, toolKind: "write", status: "pending", rawInput: { filePath: "/vault/wiki/plan.md" }, pendingPermission: false }, "/vault", 1),
    ).toMatchObject({ kind: "proposal", phase: "active", target: { kind: "wiki", ref: "wiki/plan" } });
    expect(
      libraryWorkEventFromAgentSnapshot({ id: "p1", title: null, toolKind: "write", status: "pending", rawInput: { filePath: "/vault/wiki/plan.md" }, pendingPermission: true }, "/vault", 2),
    ).toMatchObject({ kind: "waiting", phase: "active" });
    expect(
      libraryWorkEventFromAgentSnapshot({ id: "p2", title: null, toolKind: "edit", status: "pending", rawInput: { filePath: "/vault/wiki/plan.md" }, pendingPermission: false }, "/vault", 3),
    ).toMatchObject({ id: "acp:p2:write", workId: "acp:p2", kind: "proposal", phase: "active" });
    expect(
      libraryWorkEventFromAgentSnapshot({ id: "p2", title: null, toolKind: "edit", status: "pending", rawInput: { filePath: "/vault/wiki/plan.md" }, pendingPermission: true }, "/vault", 3),
    ).toMatchObject({ workId: "acp:p2", kind: "waiting", phase: "active" });
    expect(libraryWorkEventFromAgentSnapshot({ id: "x", title: null, toolKind: "shell", status: "pending", rawInput: {}, pendingPermission: false }, "/vault", 3)).toBeNull();
    expect(libraryWorkEventFromAgentSnapshot({ id: "done", title: null, toolKind: "read", status: "completed", rawInput: { path: "sources/a.txt" }, pendingPermission: false }, "/vault", 4)).toBeNull();
  });

  it("waits for the person whatever the agent asks to do, a command as much as a page", () => {
    expect(libraryWorkEventFromAgentSnapshot({ id: "sh", title: "Bash", toolKind: "execute", status: "waiting-permission", rawInput: { command: "shasum -a 256 sources/*" }, pendingPermission: true }, "/vault", 3))
      .toMatchObject({ kind: "waiting", phase: "active", target: null });
  });

  it("follows Atlas's own source reader as a read, whatever kind its adapter gives it and however it spells the name", () => {
    const title = "mcp__atlas-vault__read_source";
    const composed = "sources/회의록.docx";
    for (const path of [composed, composed.normalize("NFD"), `/vault/${composed.normalize("NFD")}`]) {
      const call = { id: "r", title, toolKind: "other", rawInput: { path } };
      expect(libraryWorkEventFromAgentSnapshot({ ...call, status: "in_progress", pendingPermission: false }, "/vault", 1)).toMatchObject({ kind: "read", target: { ref: composed } });
      expect(agentStepResult({ ...call, kind: "tool", status: "completed" }, "/vault")).toEqual({ kind: "read", ref: composed, isDone: true });
      expect(completedAgentReadEvent({ ...call, kind: "tool", status: "completed" }, "/vault", 2)?.target?.ref).toBe(composed);
    }
    const codex = { kind: "tool", title: "atlas-vault: read_source", toolKind: "other", status: "completed", rawInput: { server: "atlas-vault", tool: "read_source", arguments: { path: composed } } };
    expect(agentStepResult(codex, "/vault")?.ref).toBe(composed);
    expect(agentStepResult({ ...codex, rawInput: { ...codex.rawInput, server: "drive" } }, "/vault")).toBeNull();
  });

  it("makes local reads active only while executing and turns a failed proposal into an error receipt", () => {
    expect(
      libraryWorkEventFromLocalSnapshot({ id: "r1", name: "read_source_text", args: { path: "sources/plan.txt" }, phase: "active", outcome: null }, "/vault", 1),
    ).toMatchObject({ kind: "read", phase: "active", target: { kind: "source", ref: "sources/plan.txt" } });
    expect(
      libraryWorkEventFromLocalSnapshot({ id: "p1", name: "propose_wiki_page", args: { slug: "plan" }, phase: "complete", outcome: "error" }, "/vault", 2),
    ).toMatchObject({ kind: "error", phase: "complete", target: null });
  });

  it("does not turn a local compiler's empty wait into graph work", () => {
    expect(localCompileWaitingEvent("turn-1", 1, false)).toBeNull();
    expect(localCompileWaitingEvent("turn-1", 1, true)).toMatchObject({
      workId: "local:turn-1",
      kind: "waiting",
      phase: "active",
    });
    expect(localCompileWaitingEvent("turn-1", 1, true, ["wiki/answers/date.md"])?.target)
      .toEqual({ kind: "wiki", ref: "wiki/answers/date" });
    expect(localCompileWaitingEvent("turn-1", 1, true, ["wiki/a.md", "wiki/b.md"])?.target).toBeNull();
  });

  it("identifies existing nested wiki reads and proposals without guessing another path", () => {
    for (const name of ["read_wiki_page", "propose_wiki_page"]) {
      expect(libraryWorkEventFromLocalSnapshot({ id: name, name, args: { slug: "wiki/answers/release-date" }, phase: "active", outcome: null }, "/vault", 1))
        .toMatchObject({ kind: name === "read_wiki_page" ? "read" : "proposal", target: { kind: "wiki", ref: "wiki/answers/release-date" } });
      expect(libraryWorkEventFromLocalSnapshot({ id: name, name, args: { slug: "wiki/../outside" }, phase: "active", outcome: null }, "/vault", 1)?.target).toBeNull();
    }
  });

  it.each(["plan", "wiki/plan.md"])("shows an existing Wiki read at its own target: %s", (slug) => {
    expect(libraryWorkEventFromLocalSnapshot({
      id: "wiki-read", name: "read_wiki_page", args: { slug }, phase: "active", outcome: null,
    }, "/vault", 1)).toMatchObject({ kind: "read", phase: "active", target: { kind: "wiki", ref: "wiki/plan" } });
    expect(libraryWorkEventFromLocalSnapshot({
      id: "wiki-read", name: "read_wiki_page", args: { slug }, phase: "complete", outcome: "error",
    }, "/vault", 2)).toMatchObject({ kind: "error", phase: "complete", target: null });
  });

  it.each(["../plan", "sources/plan.md", "wiki/../outside", "wiki/_template.md", "plan\\other", "plan.md"])(
    "does not infer a local Wiki target from a refused name: %s", (slug) => {
      expect(libraryWorkEventFromLocalSnapshot({
        id: "wiki-read", name: "read_wiki_page", args: { slug }, phase: "active", outcome: null,
      }, "/vault", 1)?.target).toBeNull();
    },
  );

  it("records only a completed agent read and observed or successful writes", () => {
    expect(completedAgentReadEvent({ id: "read", kind: "tool", toolKind: "read", status: "pending", rawInput: { path: "sources/a.txt" } }, "/vault", 1)).toBeNull();
    expect(completedAgentReadEvent({ id: "read", kind: "tool", toolKind: "read", status: "failed", rawInput: { path: "sources/a.txt" } }, "/vault", 1)).toBeNull();
    expect(completedAgentReadEvent({ id: "read", kind: "tool", toolKind: "read", status: "cancelled", rawInput: { path: "sources/a.txt" } }, "/vault", 1)).toBeNull();
    expect(completedAgentReadEvent({ id: "read", kind: "tool", toolKind: "read", status: "completed", rawInput: { path: "sources/a.txt" } }, "/vault", 2)).toMatchObject({ kind: "read", phase: "complete" });
    expect(observedWikiWriteEvents(new Map([["wiki/a", 1]]), new Map([["wiki/a", 1], ["wiki/b", 2]]), 3)).toEqual([
      expect.objectContaining({ kind: "write", target: { kind: "wiki", ref: "wiki/b" } }),
    ]);
    expect(observedWikiWriteEvents(new Map(), new Map([["wiki/_log", 3]]), 3)).toEqual([]);
    expect(successfulLocalWriteEvents(["wiki/local.md"], "turn-1", 4)).toEqual([
      expect.objectContaining({ kind: "write", target: { kind: "wiki", ref: "wiki/local" } }),
    ]);
  });

  it("bounds receipts and clears waiting when the turn no longer has a real active step", () => {
    const active = { id: "wait", kind: "waiting" as const, phase: "active" as const, target: null, at: 1 };
    let activity = beginLibraryWork(EMPTY_LIBRARY_WORK_ACTIVITY, active);
    expect(activity).toMatchObject({ isActive: true, current: active });
    activity = clearLibraryWork(activity);
    expect(activity).toMatchObject({ isActive: false, current: null });
    for (let index = 0; index < LIBRARY_WORK_EVENT_LIMIT + 2; index += 1) {
      activity = completeLibraryWork(activity, { id: `r${index}`, kind: "read", phase: "complete", target: null, at: index });
    }
    expect(activity.recent).toHaveLength(LIBRARY_WORK_EVENT_LIMIT);
    expect(activity.recent[0]?.id).toBe(`r${LIBRARY_WORK_EVENT_LIMIT + 1}`);
  });

  it("appends a receipt without ending unrelated work, but completes its own matching tool", () => {
    const active = {
      id: "acp:next:read",
      workId: "acp:next",
      kind: "read" as const,
      phase: "active" as const,
      target: null,
      at: 1,
    };
    const receipt = {
      id: "acp:previous:read-complete",
      workId: "acp:previous",
      kind: "read" as const,
      phase: "complete" as const,
      target: null,
      at: 2,
    };
    const current = beginLibraryWork(EMPTY_LIBRARY_WORK_ACTIVITY, active);
    expect(appendLibraryWorkReceipt(current, receipt)).toMatchObject({ isActive: true, current: active, recent: [receipt] });
    expect(completeLibraryWork(current, receipt)).toMatchObject({ isActive: true, current: active, recent: [receipt] });
    expect(completeLibraryWork(current, { ...receipt, id: "acp:next:read-complete", workId: "acp:next" })).toMatchObject({ isActive: false, current: null });
  });
});
