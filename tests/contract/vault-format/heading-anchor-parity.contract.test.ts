import { describe, expect, it } from "vitest";

import { extractHeadings as extractScripts } from "../../../scripts/docs-vault/generator/markdown-fields.mjs";
import { noteDetailOf } from "../../helpers/ontology-through-rust";

const extractApp = async (body: string) => (await noteDetailOf(body)).headings;

/**
 * The bundling script writes the bundled samples' outlines and the app reads an opened note's in Rust;
 * both must give the ids the viewer renders (`remarkHeadingAnchors`), so neither copy may drift.
 */
const BODIES: readonly string[] = [
  ["## Setup", "## Setup", "## Setup 1", "## Setup"].join("\n"),
  ["# 検索", "## 搜索设置", "## 검색 설정", "## Café"].join("\n"),
  ["## Use `pnpm` — **fast**", "## [Linked](https://example.com) title", "## snake_case   gaps"].join("\n"),
  ["```", "## Not a heading", "```", "## After the fence", "## !!!"].join("\n"),
  ["## Café decomposed", "### Café decomposed"].join("\n"),
];

describe("heading anchor parity", () => {
  it("the bundling script and the app give every heading the same anchor", async () => {
    for (const body of BODIES) expect(extractScripts(body), body).toEqual(await extractApp(body));
  });

  it("counts repeats per document and keeps letters of every script", async () => {
    expect((await extractApp(BODIES[0]!)).map((heading) => heading.slug)).toEqual(["setup", "setup-1", "setup-1-1", "setup-2"]);
    expect((await extractApp(BODIES[1]!)).map((heading) => heading.slug)).toEqual(["検索", "搜索设置", "검색-설정", "café"]);
  });
});
