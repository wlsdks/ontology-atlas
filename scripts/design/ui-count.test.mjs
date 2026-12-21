import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { formatCount, parseCountArgs, summarizePieces } from "./ui-count.mjs";

const SCRATCH = mkdtempSync(path.join(tmpdir(), "ui-count-test-"));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));

test("reads pages, a query and URLs, and refuses a missing page or an unknown flag", () => {
  writeFileSync(path.join(SCRATCH, "a.html"), "a");
  const options = parseCountArgs(["--", "a.html?s=2", "http://127.0.0.1:1/ko/", "--width=1040"], { cwd: SCRATCH });
  assert.match(options.targets[0], /^file:.*a\.html\?s=2$/);
  assert.equal(options.targets[1], "http://127.0.0.1:1/ko/");
  assert.equal(options.width, 1040);
  for (const argv of [[], ["none.html"], ["a.html", "--wide"], ["a.html", "--width=0"]]) assert.throws(() => parseCountArgs(argv, { cwd: SCRATCH }));
});

test("counts styles apart from sizes and names the texts that stand twice", () => {
  const piece = (text, changes = {}) => ({ text, size: "16px", weight: "400", family: "sans-serif", colour: "#111", ...changes });
  const count = summarizePieces([piece("cargo test"), piece("cargo test", { colour: "#555" }), piece("5 agents", { weight: "700" })]);
  assert.deepEqual(count, { pieces: 3, words: 6, withFigure: 1, sizes: 1, colours: 2, styles: 3, repeated: ["cargo test"] });
  assert.match(formatCount("x", count), /stands more than once: cargo test/);
});
