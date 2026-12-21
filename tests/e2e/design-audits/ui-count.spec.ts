import { expect, test } from "@playwright/test";

import { readPieces, summarizePieces } from "../../../scripts/design/ui-count.mjs";

/** `pnpm ui:count` reads the text a person can see; what hides text is only decided by a real browser. */
test("counts what stands in the window and nothing hidden, clipped away or below it", async ({ page }) => {
  await page.setContent(`<!doctype html><body style="font:16px sans-serif;color:#111">
    <h1 style="font-size:32px">Agents 5</h1><p>cargo test</p><p style="color:#555">cargo test</p>
    <div id="side"><b>Build</b></div><div id="empty"></div>
    <p style="display:none">gone</p><p style="visibility:hidden">gone</p><p style="opacity:0">gone</p>
    <p style="position:absolute;width:1px;height:1px;overflow:hidden;font-size:1px">gone</p>
    <p style="position:absolute;top:5000px">below</p><script>void "gone"</script>`);
  const pieces = (scope: string) => page.evaluate(readPieces, scope);
  expect(summarizePieces((await pieces("body"))!)).toEqual({ pieces: 4, words: 7, withFigure: 1, sizes: 2, colours: 2, styles: 4, repeated: ["cargo test"] });
  expect(await pieces("#side")).toHaveLength(1);
  expect(await pieces("#empty")).toEqual([]);
  expect(await pieces("#missing")).toBeNull();
});
