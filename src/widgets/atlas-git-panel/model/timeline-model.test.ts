import { describe, expect, it } from "vitest";

import { readCommitScope } from "./commit-scope";
import { buildTimeline, type TimelineInput, type TimelineItem } from "./timeline-model";

const NOW = Date.parse("2026-12-09T04:00:00.000Z");
const at = (iso: string) => ({ isoTime: iso });
const commits = [
  at("2026-12-08T11:00:00.000Z"), // only here
  at("2026-12-08T07:20:00.000Z"), // yesterday
  at("2026-12-08T01:05:00.000Z"), // yesterday
  at("2026-12-06T09:41:00.000Z"),
];
const base: TimelineInput = {
  behind: 1,
  pendingCount: 3,
  confirming: false,
  commits,
  stretches: ["unpushed", "shared", "shared", "shared"],
  split: "tracking" as const,
  referenceMs: NOW,
  locale: "en",
  timeZone: "Asia/Seoul",
};

const shape = (items: TimelineItem[]) =>
  items.map((item) =>
    item.type === "section"
      ? `section:${item.section}`
      : item.type === "day"
        ? `day:${item.bucket.key}`
        : item.type === "commit-row"
          ? `${item.stretch}:${item.index}`
          : item.type === "pending-row"
            ? `pending:${item.index}`
            : item.type === "outside-row"
              ? `outside:${item.count}`
              : item.type,
  );

describe("buildTimeline", () => {
  it("orders remote, not committed, only here, then shared, with shared commits under day labels", () => {
    expect(shape(buildTimeline(base))).toEqual([
      "section:remote",
      "remote-row",
      "section:pending",
      "pending:0",
      "pending:1",
      "pending:2",
      "section:unpushed",
      "unpushed:0",
      "section:shared",
      "day:2026-12-08",
      "shared:1",
      "shared:2",
      "day:2026-12-06",
      "shared:3",
    ]);
  });

  it("puts the composer after the changed rows while the confirm is open", () => {
    const items = shape(buildTimeline({ ...base, confirming: true }));
    expect(items.indexOf("composer")).toBe(items.indexOf("pending:2") + 1);
  });

  it("opens on history without an empty heading when nothing is edited", () => {
    const items = shape(buildTimeline({ ...base, pendingCount: 0, behind: 0, stretches: commits.map(() => "shared") }));
    expect(items.slice(0, 2)).toEqual(["section:shared", "day:2026-12-08"]);
  });

  it("with a remote but an unknown split, the commits are one neutral stretch, neither only here nor shared", () => {
    const timeline = buildTimeline({ ...base, split: "unknown", behind: null, pendingCount: 0, stretches: commits.map(() => "commits") });
    const items = shape(timeline);
    expect(items).not.toContain("section:unpushed");
    expect(items).not.toContain("section:shared");
    expect(items.slice(0, 3)).toEqual(["section:commits", "day:2026-12-08", "commits:0"]);
    for (const item of timeline) if (item.type === "commit-row") expect(item.stretch).toBe("commits");
  });

  it("without any remote, every commit read is only here, grouped by day, with no shared stretch", () => {
    const items = shape(
      buildTimeline({ ...base, split: "local", behind: null, pendingCount: 0, stretches: commits.map(() => "unpushed") }),
    );
    expect(items).not.toContain("section:remote");
    expect(items).not.toContain("section:shared");
    expect(items.slice(0, 4)).toEqual(["section:unpushed", "day:2026-12-08", "unpushed:0", "unpushed:1"]);
  });

  it("groups commits only here by identity even when a shared one sits between them", () => {
    const items = shape(
      buildTimeline({ ...base, pendingCount: 0, behind: 0, stretches: ["unpushed", "shared", "unpushed", "shared"] }),
    );
    expect(items.filter((item) => item.startsWith("unpushed:"))).toEqual(["unpushed:0", "unpushed:2"]);
    expect(items.filter((item) => item.startsWith("shared:"))).toEqual(["shared:1", "shared:3"]);
  });
});

describe("buildTimeline with each commit's stretch read by identity", () => {
  /*
   * The folder's list holds one of two commits only here; the other touches only a folder outside
   * the vault, so the list leaves it out. The older commit below it is already on the upstream.
   */
  const OUTSIDE_ONLY = "b".repeat(40);
  const listed = [
    { hash: "a".repeat(40), isoTime: "2026-12-08T11:00:00.000Z" },
    { hash: "c".repeat(40), isoTime: "2026-12-08T07:20:00.000Z" },
    { hash: "d".repeat(40), isoTime: "2026-12-06T09:41:00.000Z" },
  ];
  const scope = readCommitScope({
    split: "tracking",
    ahead: 2,
    aheadHashes: [listed[0].hash, OUTSIDE_ONLY],
    aheadIdsCut: false,
    aheadWithoutMerges: 2,
    aheadInFolder: 1,
    inSubfolder: true,
    commits: listed,
  });

  it("marks only the listed commit the upstream lacks, never the pushed one below it", () => {
    const items = shape(
      buildTimeline({ ...base, pendingCount: 0, behind: 0, commits: listed, stretches: scope.stretches }),
    );
    expect(items.filter((item) => item.startsWith("unpushed:"))).toEqual(["unpushed:0"]);
    expect(items.filter((item) => item.startsWith("shared:"))).toEqual(["shared:1", "shared:2"]);
  });

  it("counts the commit only here that the folder's list does not show", () => {
    expect(scope.unpushed).toEqual(new Set([listed[0].hash]));
    expect(scope.outsideFolder).toBe(1);
  });

  it("names the commits outside the folder under only here, so the section counts what its station does", () => {
    const items = shape(
      buildTimeline({ ...base, pendingCount: 0, behind: 0, commits: listed, stretches: scope.stretches, outsideFolder: scope.outsideFolder }),
    );
    expect(items.slice(0, 3)).toEqual(["section:unpushed", "unpushed:0", "outside:1"]);
  });

  it("draws only here for commits outside the folder alone", () => {
    const items = shape(
      buildTimeline({ ...base, pendingCount: 0, behind: 0, commits: listed, stretches: ["shared", "shared", "shared"], outsideFolder: 2 }),
    );
    expect(items.slice(0, 3)).toEqual(["section:unpushed", "outside:2", "section:shared"]);
  });

  it("names none when the count may reach outside but is not known", () => {
    for (const outsideFolder of ["maybe", null] as const) {
      const items = shape(buildTimeline({ ...base, pendingCount: 0, behind: 0, commits: listed, stretches: scope.stretches, outsideFolder }));
      expect(items.some((item) => item.startsWith("outside:"))).toBe(false);
    }
  });
});
