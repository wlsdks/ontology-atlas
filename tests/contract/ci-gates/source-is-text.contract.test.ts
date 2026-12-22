import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { repositoryFiles } from "../../helpers/repository-files";

/**
 * Source files are text: one NUL byte makes git treat a file as binary, so diffs are unreviewable
 * and grep silently skips it. Use `JSON.stringify([...])` for composite keys; compare fields to sort.
 */

const ROOTS = ["src", "app", "mcp", "scripts", "tests"] as const;
const EXTENSIONS = new Set([".ts", ".tsx", ".mjs", ".js", ".json", ".css", ".md"]);

const sourceFiles = () => repositoryFiles(ROOTS).filter((path) => EXTENSIONS.has(path.slice(path.lastIndexOf("."))));

describe("source is text — git and grep must be able to see it", () => {
  it("no source file has a NUL byte", () => {
    const files = sourceFiles();
    // Idling guard — with an empty list, the "0 violations" below proves nothing.
    expect(files.length, "no file scanned — the path list is stale").toBeGreaterThan(1_000);

    const offenders = files.filter((file) => readFileSync(file).includes(0x00));
    expect(
      offenders,
      "A single NUL makes git treat the file as binary: the pull request shows no diff " +
        "(it cannot be reviewed) and grep silently answers zero matches. Build composite keys with " +
        "JSON.stringify([...]), and sort by comparing fields in order instead of concatenating them.",
    ).toEqual([]);
  });
});
