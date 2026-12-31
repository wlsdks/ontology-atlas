import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * `pnpm build` may skip its type check only where the required Checks gate already ran
 * `pnpm typecheck` on the same program: the browser builds of a pull request and of main, and the release files, which a
 * release takes only with a green Checks run of their tree (`release-files.contract.test.ts`).
 */

const WORKFLOWS = path.join(process.cwd(), ".github/workflows");
const SKIP = "ATLAS_BUILD_SKIP_TYPECHECK";

const executable = (source: string) => source.replace(/^\s*#.*$/gm, "");

describe("build type-check skip", () => {
  const files = readdirSync(WORKFLOWS).filter((name) => name.endsWith(".yml"));
  const skipping = files.filter((file) => executable(readFileSync(path.join(WORKFLOWS, file), "utf8")).includes(SKIP));

  it("is set only by the workflows whose commit the Checks gate type-checks", () => {
    expect(files.length, "no workflow was read").toBeGreaterThan(5);
    expect(skipping.sort()).toEqual(["build-release-files-macos.yml", "build-release-files.yml", "e2e.yml", "website-browser.yml"]);
  });
});
