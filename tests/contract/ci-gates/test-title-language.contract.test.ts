import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { areaGate, changedPaths, sourceArea } from "../../../scripts/quality/source-areas.mjs";
import { nonLatinTestTitles, isTestSourcePath } from "../../../scripts/quality/source-language/test-titles.mjs";
import { judgeRatchet, resolveRatchetBase } from "../lib/ratchet-base";

/**
 * A diff gate: each area a change touches may not gain Han, kana or Hangul in test titles or
 * assertion messages over its merge base. On `main` the change is empty by construction, so the
 * gate's subject is checked separately: the path filter must find the repository's test files, and
 * a planted title in a planted file must be counted in the area the gate judges.
 */

const base = resolveRatchetBase();
const changed = changedPaths(base).filter(isTestSourcePath);

function hangulIn(root: string, path: string) {
  const file = join(root, path);
  return existsSync(file) ? nonLatinTestTitles(path, readFileSync(file, "utf8")) : [];
}

/** Groups test paths by the area whose ratchet judges them. */
function byArea(paths: readonly string[]): Map<string, string[]> {
  const areas = new Map<string, string[]>();
  for (const path of paths) {
    const area = sourceArea(path)!;
    areas.set(area, [...(areas.get(area) ?? []), path]);
  }
  return areas;
}

const countIn = (root: string, paths: readonly string[]) => paths.reduce((sum, path) => sum + hangulIn(root, path).length, 0);

describe("test titles and assertion messages", () => {
  it("add no Han, kana or Hangul in any area this change touches", () => {
    const failures: string[] = [];
    for (const [area, paths] of byArea(changed)) {
      const judgement = judgeRatchet({
        gate: areaGate("test-title-hangul", area),
        measure: (root) => countIn(root, paths),
        reads: changed,
        fallback: Number.POSITIVE_INFINITY,
        base,
      });
      if (judgement.current <= judgement.ceiling) continue;
      const offenders = paths.flatMap((path) =>
        hangulIn(process.cwd(), path).map((entry) => `  ${path}:${entry.line} ${entry.kind} ${entry.text}`),
      );
      failures.push([`${judgement.gate}: ${judgement.current} > ${judgement.ceiling}`, ...offenders, judgement.explain].join("\n"));
    }
    expect(failures, failures.join("\n\n")).toEqual([]);
  });
});

describe("the gate's subject", () => {
  const scratch = mkdtempSync(join(tmpdir(), "test-title-language-"));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it("the path filter finds test files in the source, tests and scripts areas", () => {
    const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 1 << 26 })
      .split("\n")
      .filter((path) => path !== "" && isTestSourcePath(path));
    const areas = new Set(tracked.map((path) => sourceArea(path)?.split("/")[0]));
    expect([...areas]).toEqual(expect.arrayContaining(["src", "tests", "scripts"]));
  });

  it("a planted non-Latin title is counted in the area that changed", () => {
    const planted = "src/widgets/probe/ui/Probe.test.tsx";
    const title = String.fromCodePoint(0xd55c, 0xae00);
    mkdirSync(dirname(join(scratch, planted)), { recursive: true });
    writeFileSync(join(scratch, planted), `it('${title}', () => {});\nexpect(1, 'plain').toBe(1);\n`);
    const areas = byArea([planted]);
    expect([...areas.keys()]).toEqual(["src/widgets"]);
    expect(countIn(scratch, areas.get("src/widgets")!)).toBe(1);
  });
});
