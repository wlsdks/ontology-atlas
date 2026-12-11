import assert from "node:assert/strict";
import test from "node:test";

import { glibcFloorProblems } from "./check-glibc-floor.mjs";

const imported = (version) => `0000000000000000      DF *UND*\t0000000000000000 (GLIBC_${version}) memcpy`;
const defined = (version) => `00000000000a1b2c g    DF .text\t0000000000000040 (GLIBC_${version}) memcpy`;
const listing = (...lines) => [{ file: "usr/bin/ontology-atlas", objdumpText: lines.join("\n") }];

test("a program that imports a symbol newer than the floor is refused", () => {
  assert.deepEqual(glibcFloorProblems(listing(imported("2.17"), imported("2.36")), "2.35"), [
    "usr/bin/ontology-atlas needs GLIBC_2.36, newer than GLIBC_2.35",
  ]);
});

test("imports at or below the floor, private symbols and defined symbols pass", () => {
  assert.deepEqual(glibcFloorProblems(listing(imported("2.4"), imported("2.35")), "2.35"), []);
  assert.deepEqual(glibcFloorProblems(listing(imported("PRIVATE")), "2.35"), []);
  assert.deepEqual(glibcFloorProblems(listing(defined("2.38")), "2.35"), []);
});
