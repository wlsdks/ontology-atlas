import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ORGANIZATION_TEMPLATE } from "@/shared/lib/vault-folder/organization-template";

const read = (...path: string[]) => readFileSync(join(process.cwd(), ...path), "utf8");

/** Section 12's text with its headings raised back the two levels the specification lowered them. */
function sectionTwelveShape(spec: string): string {
  const start = spec.indexOf("\n### The shape of an organization document\n");
  const end = spec.indexOf("\n---\n\n*This document lives at");
  expect(start, "section 12 holds the shape contract").toBeGreaterThan(-1);
  let fence: string | null = null;
  return spec
    .slice(start + 1, end)
    .trimEnd()
    .split("\n")
    .map((line) => {
      const opening = /^(`{3,})/.exec(line);
      if (opening) {
        fence = fence === null ? opening[1]! : line.trim() === fence ? null : fence;
        return line;
      }
      return fence === null && /^#{3,6} /.test(line) ? line.slice(2) : line;
    })
    .join("\n");
}

describe("the organization template", () => {
  it("is the shape specification's contract, down to what never goes in, with the one line for the people named", () => {
    const shape = read("docs", "specs", "2026-12-04-organization-shape.md");
    // The introduction above this sentence is the file's own: the specification's speaks of other specifications.
    const rules = (text: string) => text.slice(text.indexOf("An organization folder describes how"));
    const contract = rules(shape.slice(0, shape.indexOf("## Appendix"))).trimEnd();
    expect(rules(ORGANIZATION_TEMPLATE)).toBe(`${contract}\n\nWrite every line as if the person named in it will read it.\n`);
  });

  it("is what section 12 of the specification says, word for word", () => {
    expect(sectionTwelveShape(read("docs", "ONTOLOGY-ATLAS-SPEC.md"))).toBe(ORGANIZATION_TEMPLATE.trimEnd());
  });
});
