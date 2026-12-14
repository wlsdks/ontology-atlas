import { expect, it, vi } from "vitest";

import { readSourcesUnits, SOURCE_READS_AT_ONCE } from "./read-sources-units";

const client = vi.hoisted(() => ({ readSourceUnits: vi.fn() }));
vi.mock("@/shared/lib/library/source-text-client", () => client);

const sources = (name: string, count: number) => Array.from({ length: count }, (_, index) => ({ path: `sources/${name}-${index}.txt` }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Reads held until landed, with every path asked for. */
function holdReads() {
  const asked: string[] = [];
  const land = new Map<string, () => void>();
  client.readSourceUnits.mockImplementation((_root: string, path: string) => new Promise((resolve) => {
    asked.push(path);
    land.set(path, () => { land.delete(path); resolve({ units: [] }); });
  }));
  return { asked, land, inFlight: () => land.size };
}

it("keeps the reads in flight to a fixed few over two searches, and stops asking for the one that was dropped", async () => {
  const { asked, land, inFlight } = holdReads();
  let firstWanted = true;
  const firstRead: string[] = [];
  const secondRead: string[] = [];
  const first = readSourcesUnits({ rootPath: "/vault", sources: sources("first", 20), wanted: () => firstWanted, onRead: (source) => firstRead.push(source.path) });
  await settle();
  expect(inFlight()).toBe(SOURCE_READS_AT_ONCE);

  land.get("sources/first-0.txt")!();
  await settle();
  expect(firstRead).toEqual(["sources/first-0.txt"]);
  expect(inFlight()).toBe(SOURCE_READS_AT_ONCE);

  const askedForFirst = asked.length;
  firstWanted = false;
  const second = readSourcesUnits({ rootPath: "/vault", sources: sources("second", 6), wanted: () => true, onRead: (source) => secondRead.push(source.path) });
  let most = 0;
  while (inFlight() > 0) {
    most = Math.max(most, inFlight());
    [...land.values()][0]!();
    await settle();
  }
  await Promise.all([first, second]);
  expect(most).toBe(SOURCE_READS_AT_ONCE);
  expect(asked.filter((path) => path.includes("first"))).toHaveLength(askedForFirst);
  expect(firstRead).toEqual(["sources/first-0.txt"]);
  expect(secondRead.toSorted()).toEqual(sources("second", 6).map((source) => source.path));
});

it("hands on a file that could not be read as null and goes on with the rest", async () => {
  client.readSourceUnits.mockImplementation(async (_root: string, path: string) => {
    if (path.endsWith("-0.txt")) throw new Error("source-damaged");
    return { units: [] };
  });
  const read = new Map<string, boolean>();
  await readSourcesUnits({ rootPath: "/vault", sources: sources("mixed", 6), wanted: () => true, onRead: (source, units) => read.set(source.path, units !== null) });
  expect(read.size).toBe(6);
  expect([...read].filter(([, readable]) => !readable).map(([path]) => path)).toEqual(["sources/mixed-0.txt"]);
});
