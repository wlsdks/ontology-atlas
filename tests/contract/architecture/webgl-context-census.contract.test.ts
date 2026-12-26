import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { blankComments } from "../../../scripts/quality/source-language/inventory.mjs";
import { repositoryFiles } from "../../helpers/repository-files";

const LICENSED = {
  "src/shared/lib/map-canvas/webgl-probe.ts": "the renderer probe that decides whether WebGL is hardware",
  "src/widgets/ontology-map/light/light-layer.ts": "the map's light layer, which draws light only",
  "src/widgets/ontology-map/neural-gl/neural-gl.ts": "Neural's three.js painter, loaded on first entry to Neural",
  "src/views/library/expressive/constellation-scene.ts": "the Library constellation's three.js scene",
  "src/features/terminal/screen/graphics-card.ts": "each shown terminal's letters, two at most, drawn by the terminal library and given back when it leaves the page",
} as const;

const WEBGL = /getContext\(\s*["'`](?:webgl2?|experimental-webgl)["'`]|\bWebGLRenderer\b/;

function productSources(): string[] {
  return repositoryFiles(["src", "app"])
    .filter((file) => /\.(ts|tsx)$/.test(file) && !/\.(test|spec)\.tsx?$/.test(file));
}

function opensWebgl(file: string, source: string): boolean {
  // Blanking comments is the cost, so only a file that names WebGL at all pays it.
  return /webgl/i.test(source) && WEBGL.test(blankComments(file, source));
}

describe("WebGL context census", () => {
  const openers = productSources().filter((file) => opensWebgl(file, readFileSync(file, "utf8")));

  it("opens a WebGL context only in the probe, the light layer, Neural's painter, the Library three.js scene and the shown terminals", () => {
    expect(openers.filter((file) => !(file in LICENSED))).toEqual([]);
  });

  it("finds every licensed opener, so the census is not reading an empty tree", () => {
    expect([...openers].sort()).toEqual(Object.keys(LICENSED).sort());
  });

  it("counts a context opened in code and ignores one named in a comment", () => {
    expect(opensWebgl("probe.ts", 'const gl = canvas.getContext("webgl2");')).toBe(true);
    expect(opensWebgl("probe.ts", "const renderer = new THREE.WebGLRenderer();")).toBe(true);
    expect(opensWebgl("probe.ts", '// canvas.getContext("webgl2") is not opened here\nexport const x = 1;')).toBe(false);
  });
});
