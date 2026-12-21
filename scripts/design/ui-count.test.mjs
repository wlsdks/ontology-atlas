import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { countScreens, formatCount, parseCountArgs } from "./ui-count.mjs";

const SCRATCH = mkdtempSync(path.join(tmpdir(), "ui-count-test-"));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));

function pageWith(name, body) {
  writeFileSync(path.join(SCRATCH, name), `<!doctype html><meta charset="utf-8"><body style="font:16px sans-serif;color:#111">${body}`);
  return parseCountArgs([name], { cwd: SCRATCH });
}

test("counts what a person sees in the window and nothing hidden, clipped away or below it", async () => {
  const options = pageWith("seen.html", `
    <h1 style="font-size:32px">Agents 5</h1><p>cargo test</p><p style="color:#555">cargo test</p>
    <div id="side"><b>Build</b></div>
    <p style="display:none">gone</p><p style="visibility:hidden">gone</p><p style="opacity:0">gone</p>
    <p style="position:absolute;width:1px;height:1px;overflow:hidden;font-size:1px">gone</p>
    <p style="position:absolute;top:5000px">below</p><script>void "gone"</script>`);
  const [{ count }] = await countScreens(options);
  assert.deepEqual(count, { pieces: 4, words: 7, withFigure: 1, sizes: 2, colours: 2, styles: 4, repeated: ["cargo test"] });
  const [{ count: side }] = await countScreens({ ...options, scope: "#side" });
  assert.equal(side.pieces, 1);
});

test("refuses a page with nothing to count instead of printing zero", async () => {
  const empty = pageWith("empty.html", "");
  await assert.rejects(countScreens(empty), /shows no text/);
  await assert.rejects(countScreens({ ...empty, scope: "#missing" }), /nothing matching #missing/);
});

test("reads pages, a query and URLs, and refuses a missing page or an unknown flag", () => {
  writeFileSync(path.join(SCRATCH, "a.html"), "a");
  const options = parseCountArgs(["--", "a.html?s=2", "http://127.0.0.1:1/ko/", "--width=1040"], { cwd: SCRATCH });
  assert.match(options.targets[0], /^file:.*a\.html\?s=2$/);
  assert.equal(options.targets[1], "http://127.0.0.1:1/ko/");
  assert.equal(options.width, 1040);
  for (const argv of [[], ["none.html"], ["a.html", "--wide"], ["a.html", "--width=0"]]) assert.throws(() => parseCountArgs(argv, { cwd: SCRATCH }));
});

test("names the texts that stand twice", () => {
  const count = { pieces: 2, words: 2, withFigure: 0, sizes: 1, colours: 1, styles: 1, repeated: ["main branch"] };
  assert.match(formatCount("x", count), /stands more than once: main branch/);
});
