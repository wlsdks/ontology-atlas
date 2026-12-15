import { describe, expect, it } from "vitest";

import { importersOf } from "../../../../scripts/quality/module-importers.mjs";

const FLAT = "src/widgets/ontology-map/flat-graph";

/** The TypeScript Flat layout and its run-to-the-end fixture, which the app no longer runs: Rust lays the Flat map out. */
const TYPESCRIPT_LAYOUT = [
  "src/widgets/ontology-map/flat-graph/layout.ts",
  "src/widgets/ontology-map/flat-graph/separate.ts",
  "src/widgets/ontology-map/flat-graph/seed.ts",
  "src/widgets/ontology-map/flat-graph/drained-layout.fixture.ts",
];

/** What may still import it until it is deleted: itself, its own test, and the parity test and helper that compare it with Rust. */
const STILL_ALLOWED = [...TYPESCRIPT_LAYOUT, `${FLAT}/layout.test.ts`, `${FLAT}/flat-layout-parity.test.ts`, "tests/helpers/flat-layout-parity.ts"];

describe("the TypeScript Flat layout", () => {
  it("is imported by no source file but itself, its own test and the parity test and helper", () => {
    expect(importersOf({ modules: TYPESCRIPT_LAYOUT, allowed: STILL_ALLOWED })).toEqual([]);
  });

  it("is found where it is imported, so an empty answer above is a finding and not a blind scan", () => {
    expect(importersOf({ modules: TYPESCRIPT_LAYOUT }).map((found) => found.importer)).toContain(`${FLAT}/layout.test.ts`);
  });

  it("is told apart from another folder's layout module of the same name", () => {
    const dialLayout = importersOf({ modules: ["src/widgets/ontology-map/dial/branches/layout.ts"], folders: ["src/widgets/ontology-map/dial"] });
    expect(dialLayout.map((found) => found.importer)).toContain("src/widgets/ontology-map/dial/branches/marks.ts");
    expect(importersOf({ modules: TYPESCRIPT_LAYOUT, folders: ["src/widgets/ontology-map/dial"] })).toEqual([]);
  });
});
