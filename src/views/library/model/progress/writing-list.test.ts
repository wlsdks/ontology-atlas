import { describe, expect, it } from "vitest";

import type { LibrarySourceRow, LibraryWikiPage } from "@/entities/docs-vault";
import { sourceRow } from "@/tests/helpers/library-model-literal";

import type { WritingRun } from "../../lib/compile/writing-run";
import { writingList } from "./writing-list";

const FEES = "sources/배송 요금표.csv";
const REFUND = "sources/Refund policy.md";
const NOTES = "sources/회의/1월.md";

const run = (over: Partial<WritingRun> = {}): WritingRun => ({
  sources: [FEES, REFUND, NOTES], since: 0, isTaken: true, reading: new Set(), read: new Set(), hasWritten: false, now: null,
  open: new Set(), landed: new Set(), failed: new Set(), end: null, ...over,
});
const page = (slug: string): LibraryWikiPage => ({ slug, title: `About ${slug}`, sourcePaths: [], createdBy: null, compiledAt: null }) as unknown as LibraryWikiPage;
const pages = new Map(["wiki/배송-요금표", "wiki/refund-policy"].map((slug) => [slug, page(slug)] as const));
const FEES_PAGE = "wiki/배송-요금표";

function list(over: Partial<WritingRun>, rows: Record<string, LibrarySourceRow> = {}, isSettled = false) {
  const sources = new Map([FEES, REFUND, NOTES].map((path) => [path, rows[path] ?? sourceRow(path)] as const));
  return writingList(run(over), sources, pages, isSettled);
}
const kinds = (made: ReturnType<typeof list>) => made.rows.map((row) => row.kind);
const rings = (made: ReturnType<typeof list>) => made.rows.filter((row) => row.hasRing).length + Number(made.hasLineRing);
const done = { [FEES]: sourceRow(FEES, "compiled", { page: FEES_PAGE }) };

describe("the list of a run that writes pages", () => {
  it("says each source is read, being read or waiting, and rings the one being read", () => {
    const made = list({ read: new Set([FEES]), reading: new Set([FEES, REFUND]), now: { does: "reads", ref: REFUND } });
    expect(made.phase).toBe("reading");
    expect(kinds(made)).toEqual(["read", "reading", "waiting"]);
    expect(rings(made)).toBe(1);
  });

  it("puts a page being written on the source it is named after, and the page in its place once the folder holds it", () => {
    const writing = { hasWritten: true, now: { does: "writes", ref: FEES_PAGE } as const, open: new Set([FEES_PAGE]) };
    expect(kinds(list(writing))).toEqual(["writing", "waiting", "waiting"]);
    // The agent says the write is done; the folder has not listed the page yet.
    const said = list({ hasWritten: true, now: writing.now, landed: new Set([FEES_PAGE]) });
    expect([kinds(said)[0], said.written]).toEqual(["writing", 0]);
    const landed = list({ hasWritten: true, now: writing.now, landed: new Set([FEES_PAGE]) }, done);
    expect(landed.rows[0]).toMatchObject({ kind: "page", page: { slug: FEES_PAGE }, source: { path: FEES } });
    expect([landed.written, landed.total]).toEqual([1, 3]);
    expect(rings(landed)).toBe(1);
  });

  it("counts a page being written again only once this run wrote it", () => {
    const stale = { [FEES]: sourceRow(FEES, "stale", { page: FEES_PAGE }) };
    expect(kinds(list({}, stale))[0]).toBe("waiting");
    expect(list({ hasWritten: true, open: new Set([FEES_PAGE]), now: { does: "writes", ref: FEES_PAGE } }, stale).rows[0]).toMatchObject({ kind: "writing", hasRing: true });
    expect(kinds(list({ hasWritten: true, landed: new Set([FEES_PAGE]) }, stale))[0]).toBe("page");
  });

  it("names the page being written when no source is its own, and gives it to no other source, the last one left included", () => {
    const other = { hasWritten: true, now: { does: "writes", ref: "wiki/overview" } as const, open: new Set(["wiki/overview"]) };
    const made = list(other);
    expect(made.stray).toBe("wiki/overview");
    expect([kinds(made), rings(made)]).toEqual([["waiting", "waiting", "waiting"], 1]);
    const last = list(other, { ...done, [REFUND]: sourceRow(REFUND, "compiled", { page: "wiki/refund-policy" }) });
    expect([last.stray, kinds(last)[2]]).toEqual(["wiki/overview", "waiting"]);
  });

  it("rings nothing while the page waits for the person's OK", () => {
    const made = list({ hasWritten: true, now: { does: "asks", ref: FEES_PAGE }, open: new Set([FEES_PAGE]) });
    expect([kinds(made)[0], rings(made)]).toEqual(["asking", 0]);
  });

  it("does not count a source the agent wrote no page for because the wiki said it already", () => {
    const covered = { ...done, [REFUND]: sourceRow(REFUND, "compiled", { citedBy: [FEES_PAGE] }) };
    const made = list({ hasWritten: true, end: { how: "completed", stopReason: null, at: 1 } }, covered, true);
    expect(kinds(made)).toEqual(["page", "covered", "unwritten"]);
    expect(made.rows[1]).toMatchObject({ page: { slug: FEES_PAGE } });
    expect([made.written, made.total, made.left.map((row) => row.path)]).toEqual([1, 2, [NOTES]]);
  });

  it("ends as stopped or failed with what is left, and as done whatever ended it once nothing is", () => {
    const cut = { hasWritten: true, open: new Set(["wiki/refund-policy"]), end: { how: "cancelled", stopReason: null, at: 1 } as const };
    expect(list(cut, done, true)).toMatchObject({ phase: "stopped", written: 1, wasCut: true, hasLineRing: false });
    expect(list(cut, done, true).left).toHaveLength(2);
    expect(list({ end: { how: "failed", stopReason: "process_exited", at: 1 } }, {}, true).phase).toBe("failed");
    const all = { ...done, [REFUND]: sourceRow(REFUND, "compiled", { page: "wiki/refund-policy" }), [NOTES]: sourceRow(NOTES, "compiled", { page: FEES_PAGE }) };
    expect(list(cut, all, true).phase).toBe("done");
  });

  it("goes on as it was until the folder has had time to list the last page", () => {
    const made = list({ hasWritten: true, landed: new Set([FEES_PAGE]), now: { does: "writes", ref: FEES_PAGE }, end: { how: "completed", stopReason: null, at: 1 } });
    expect([made.phase, kinds(made)[0]]).toEqual(["writing", "writing"]);
  });

  it("names the page a covered source stands earliest in, then the one named after it, then one this run wrote, and no saved answer", () => {
    const DAILY = "wiki/2026-12-01";
    const ANSWER = "wiki/answers/refunds";
    const named = (cited: Record<string, readonly string[]>) => {
      const held = new Map(Object.entries(cited).map(([slug, sourcePaths]) => [slug, { ...page(slug), sourcePaths }] as const));
      const sources = new Map([[REFUND, sourceRow(REFUND, "compiled", { citedBy: Object.keys(cited) })]]);
      return writingList(run({ sources: [REFUND], landed: new Set([DAILY]) }), sources, held, true).rows[0];
    };
    expect(named({ [DAILY]: [NOTES, FEES, REFUND], [FEES_PAGE]: [FEES, REFUND] })).toMatchObject({ kind: "covered", page: { slug: FEES_PAGE } });
    expect(named({ [DAILY]: [NOTES, REFUND], "wiki/refund-policy": [FEES, REFUND] })).toMatchObject({ page: { slug: "wiki/refund-policy" } });
    expect(named({ "wiki/2025": [NOTES, REFUND], [DAILY]: [NOTES, REFUND] })).toMatchObject({ page: { slug: DAILY } });
    expect(named({ [ANSWER]: [REFUND], [DAILY]: [NOTES, REFUND] })).toMatchObject({ page: { slug: DAILY } });
  });
});
