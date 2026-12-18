import { describe, expect, it } from "vitest";
import CASES from "../../fixtures/frontmatter-cases.json";
import { parseFrontmatter } from "../../../scripts/lib/frontmatter-codec.mjs";

/**
 * The one frontmatter reader outside Rust: `scripts/lib/frontmatter-codec.mjs`, for `node` scripts that
 * run before any Rust is built. The matrix is tests/fixtures/frontmatter-cases.json; the app's reader
 * runs it in src-tauri/crates/vault-document/tests/frontmatter_cases.rs. A case is added there and
 * nowhere else.
 */
describe("frontmatter reader of the repository's scripts", () => {
  for (const c of CASES) {
    it(c.name, () => {
      expect(parseFrontmatter(c.input)).toEqual(c.expected);
    });
  }

  it("object meta keys do not create inherited schema fields", () => {
    const parsed = parseFrontmatter("---\n__proto__:\n  kind: domain\n  title: Forged\nsafe: value\n---\n");
    expect(Object.getPrototypeOf(parsed.frontmatter)).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(parsed.frontmatter, "kind")).toBe(false);
    expect(parsed.frontmatter.kind).toBeUndefined();
  });
});
