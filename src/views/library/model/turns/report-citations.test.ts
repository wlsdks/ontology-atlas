import { beforeEach, expect, it, vi } from "vitest";

import type { LibrarySourceRow } from "@/entities/docs-vault";

import { checkReportCitations } from "./report-citations";

const client = vi.hoisted(() => ({ readSourceUnits: vi.fn() }));
vi.mock("@/shared/lib/library/source-text-client", () => client);

const row = (path: string) => ({ path, mtime: 10, bytes: 40 }) as LibrarySourceRow;
const read = (anchors: string[], over = {}) => ({ mtimeMs: 10, byteLength: 40, units: anchors.map((anchor) => ({ anchor, text: anchor, kind: "line" })), ...over });
const check = (citations: Array<[string, string]>, wanted = () => true) => checkReportCitations({
  rootPath: "/vault", citations: citations.map(([path, anchor]) => ({ path, anchor })), sources: [row("sources/a.txt"), row("sources/b.txt")], wanted,
});

beforeEach(() => { client.readSourceUnits.mockReset(); });

it("reads each cited file once and passes when every anchor is there", async () => {
  client.readSourceUnits.mockResolvedValue(read(["l1", "l2"]));
  expect(await check([["sources/a.txt", "l1"], ["sources/b.txt", "l2"], ["sources/a.txt", "l2"]])).toBeNull();
  expect(client.readSourceUnits.mock.calls).toEqual([["/vault", "sources/a.txt"], ["/vault", "sources/b.txt"]]);
});

it("refuses a file the folder no longer lists, another version of it, and an anchor it does not have", async () => {
  expect(await check([["sources/gone.txt", "l1"]])).toEqual({ reason: "source" });
  client.readSourceUnits.mockResolvedValue(read(["l1"], { mtimeMs: 11 }));
  expect(await check([["sources/a.txt", "l1"]])).toEqual({ reason: "changed" });
  client.readSourceUnits.mockResolvedValue(read(["l1"], { byteLength: 41 }));
  expect(await check([["sources/a.txt", "l1"]])).toEqual({ reason: "changed" });
  client.readSourceUnits.mockResolvedValue(read(["l1"]));
  expect(await check([["sources/a.txt", "l10"]])).toEqual({ reason: "anchor" });
  client.readSourceUnits.mockRejectedValue("source-changing");
  expect(await check([["sources/a.txt", "l1"]])).toEqual({ reason: "unreadable", error: "source-changing" });
});

it("takes the page a citation of a PDF names, since the app reads no text from one", async () => {
  client.readSourceUnits.mockResolvedValue(read([], { format: "pdf" }));
  expect(await check([["sources/a.txt", "p2"], ["sources/a.txt", "p9"]])).toBeNull();
  expect(client.readSourceUnits).toHaveBeenCalledTimes(1);
});

it("says nothing about a report put away while its sources were read, whatever the read answered", async () => {
  for (const answer of [() => Promise.resolve(read([])), () => Promise.reject(new Error("source-damaged"))]) {
    let current = true;
    client.readSourceUnits.mockReset();
    client.readSourceUnits.mockImplementation(() => { current = false; return answer(); });
    expect(await check([["sources/a.txt", "l1"], ["sources/b.txt", "l1"]], () => current)).toBe("dropped");
    expect(client.readSourceUnits).toHaveBeenCalledTimes(1);
  }
});
