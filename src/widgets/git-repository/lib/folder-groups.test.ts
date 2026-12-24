import { describe, expect, it } from "vitest";

import { folderBesideName, groupByFolder } from "./folder-groups";

type Row = Parameters<typeof groupByFolder>[0][number];
const file = (path: string, more: Partial<Row> = {}): Row => ({ path, change: "modified", document: null, ...more });
const named = (rows: Row[]) => groupByFolder(rows).map((group) => [group.heading, group.end - group.start]);

describe("groupByFolder", () => {
  it("puts few files of several folders under the folder they share, and says the rest beside the name", () => {
    const rows = ["en", "ja", "ko", "zh"].map((locale) => file(`messages/${locale}/misc.json`));
    expect(named(rows)).toEqual([["messages", 4]]);
    expect(folderBesideName("messages/ko/misc.json", "messages")).toBe("ko");
    expect(folderBesideName("messages/ko/misc.json", "messages/ko")).toBe("");
  });

  it("splits a folder with more than eight changed files below it", () => {
    const eight = Array.from({ length: 8 }, (_, i) => file(`src/views/home/${i}.ts`));
    expect(named([...eight.slice(1), file("src/views/other/x.ts")])).toEqual([["src/views", 8]]);
    expect(named([...eight, file("src/views/other/x.ts")])).toEqual([["src/views/home", 8], ["src/views/other", 1]]);
  });

  it("keeps the files of a split folder itself under that folder", () => {
    const nine = Array.from({ length: 9 }, (_, i) => file(`lib/tree/census/${i}.ts`));
    expect(named([file("lib/tree/index.ts"), ...nine])).toEqual([["lib/tree", 1], ["lib/tree/census", 9]]);
  });

  it("does not head files deep below a top folder with that folder alone", () => {
    const rows = [file("src/shared/lib/nav/a.ts"), file("src/views/home/ui/b.tsx"), file("src/widgets/git/c.tsx")];
    expect(named(rows)).toEqual([["src/shared/lib/nav", 1], ["src/views/home/ui", 1], ["src/widgets/git", 1]]);
  });

  it("never moves a row: a folder that Git's order interrupts gets a heading for each run", () => {
    // Text order puts `src-tauri` between the files of `src` and its folders, since "-" sorts before "/".
    const rows = [file("src/index.ts"), file("src-tauri/build.rs"), file("src/app/main.ts")];
    expect(groupByFolder(rows)).toEqual([
      { heading: "src", start: 0, end: 1 },
      { heading: "src-tauri", start: 1, end: 2 },
      { heading: "src/app", start: 2, end: 3 },
    ]);
  });

  it("keeps documents under their own folders, conflicts first and root files last with no heading", () => {
    const document = { title: null, kind: "capability" };
    const rows = [
      file("src/clash.ts", { change: "conflict" }),
      file("map/capabilities/a.md", { document }),
      file("map/elements/b.md", { document }),
      file("scripts/x.mjs"),
      file(".env"),
      file("README"),
    ];
    expect(named(rows)).toEqual([[null, 1], ["map/capabilities", 1], ["map/elements", 1], ["scripts", 1], [null, 2]]);
    expect(folderBesideName("src/clash.ts", null)).toBe("src");
  });

  it("covers every row once, in order, with no rows at all too", () => {
    expect(groupByFolder([])).toEqual([]);
    const rows = Array.from({ length: 400 }, (_, i) => file(`a/${i % 7}/b${i % 13}/${i}.ts`));
    const groups = groupByFolder(rows);
    expect(groups[0]!.start).toBe(0);
    expect(groups.at(-1)!.end).toBe(400);
    for (const [i, group] of groups.slice(1).entries()) expect(group.start).toBe(groups[i]!.end);
  });
});
