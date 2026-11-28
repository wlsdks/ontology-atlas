import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The deploy workflow's variables reach the site through `envPrefix` in `vite.config.ts`, and the site
 * reads each as `import.meta.env.<key>`: a key outside the prefix is dropped by the build, and a key that
 * `src/app/vite-env.d.ts` leaves undeclared has no reader the compiler checks, so the live site loses its
 * verification tag without a failure.
 */
const ROOT = path.resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const workflowKeys = [...read(".github/workflows/deploy-pages.yml").matchAll(/^\s+(ATLAS_PUBLIC_[A-Z_]+):/gmu)].map(
  (match) => match[1]!,
);
const envPrefix = /envPrefix:\s*'([^']+)'/u.exec(read("vite.config.ts"))?.[1];
const declaredKeys = new Set(
  [...read("src/app/vite-env.d.ts").matchAll(/readonly (ATLAS_PUBLIC_[A-Z_]+)\??:/gu)].map((match) => match[1]!),
);

describe("the deploy workflow's build keys reach the Vite build", () => {
  it("finds the keys the workflow sets, so the check does not idle", () => {
    expect(workflowKeys).toContain("ATLAS_PUBLIC_GOOGLE_SITE_VERIFICATION");
  });

  it("starts every one of them with the prefix `vite.config.ts` exposes", () => {
    expect(envPrefix).toBeTruthy();
    expect(workflowKeys.filter((key) => !key.startsWith(envPrefix!))).toEqual([]);
  });

  it("declares every one of them in `src/app/vite-env.d.ts`", () => {
    expect(workflowKeys.filter((key) => !declaredKeys.has(key))).toEqual([]);
  });
});
