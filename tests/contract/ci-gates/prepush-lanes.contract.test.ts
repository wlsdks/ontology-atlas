import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * What the pre-push hook does is proved by running it (`scripts/ci/prepush.test.mjs`). That suite
 * stubs `pnpm`, so a script name the hook calls is checked here against `package.json`: a typo
 * would otherwise fail at push time on someone else's machine.
 */

const ROOT = process.cwd();
const executable = readFileSync(path.join(ROOT, ".githooks/pre-push"), "utf8")
  .split("\n")
  .filter((line) => !/^\s*#/.test(line))
  .join("\n");

describe("pre-push hook", () => {
  it("calls only pnpm scripts that exist", () => {
    const scripts = Object.keys(
      (JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
        scripts?: Record<string, string>;
      }).scripts ?? {},
    );
    // The class spans the whole token, uppercase included, so a typo is never truncated into a valid name.
    const named = [...executable.matchAll(/pnpm\s+([A-Za-z][A-Za-z0-9:_-]*)/g)]
      .map((match) => match[1])
      .filter((name) => name !== "exec");
    expect(named.length, "could not find a single pnpm script in the hook — this test idles").toBeGreaterThan(0);
    expect(named.filter((name) => !scripts.includes(name))).toEqual([]);
  });
});
