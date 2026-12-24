import path from "node:path";

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// **Read the original** rather than duplicating the glob list here — a copy drifts
// silently, creating the very blind spot this test exists to guard.
import {
  arbitrarySizeSelectors,
  rampDebtExemptions,
} from "../../../eslint.config.mjs";

/**
 * Pins coverage of the type, radius, leading, motion and shadow ramp specs. The lint config is a
 * denylist, so a newly created directory is covered; ESLint itself is run through
 * `calculateConfigForFile` rather than copying its selectors as regexes.
 */

/**
 * **Paths that do not exist yet** — one per FSD layer plus the routing root, so
 * wherever the next person puts a new surface it is covered from day one.
 */
const FUTURE_PATHS = [
  "src/views/brand-new-surface/ui/BrandNewPage.tsx",
  "src/widgets/brand-new-widget/ui/BrandNewWidget.tsx",
  "src/features/brand-new-feature/ui/BrandNewControl.tsx",
  "src/entities/brand-new-entity/ui/BrandNewCard.tsx",
  "src/shared/ui/brand-new-primitive.tsx",
  "src/shared/lib/brand-new-helper.ts",
  "src/app/brand-new-provider.tsx",
];

/** The single line the field trial planted. It trips four families at once. */
const FIELD_TRIAL_VIOLATION =
  'export const Probe = () => <div className="text-[13px] rounded-[5px] leading-[1.9] duration-300" />;\n';

/** The compliant form of the same line — ramp utilities only. Turning red here is a false positive. */
const RAMP_CLEAN =
  'export const Probe = () => <div className="text-body rounded-card leading-body" />;\n';

const PROBE_PATH = "src/views/brand-new-surface/ui/BrandNewPage.tsx";
const REPO_ROOT = path.resolve(__dirname, "../../..");
const rampSelectors = (arbitrarySizeSelectors as { selector: string }[]).map(
  (rule) => rule.selector,
);

/**
 * Explicit timeout: this is the only contract that runs real ESLint over files, so it is slow with
 * high variance, and a gate that fails on time is noise. 30 seconds still catches a genuine loop.
 */
const ESLINT_CASE_TIMEOUT_MS = 30_000;

/** Uses the repository's real `eslint.config.mjs` as is. */
const eslint = new ESLint({ cwd: REPO_ROOT });

/** A path no config reaches (`undefined`) gets no selector, so it reads as uncovered. */
function selectorsFor(config: { rules?: Record<string, unknown> } | undefined): string[] {
  const entry = config?.rules?.["no-restricted-syntax"];
  if (!Array.isArray(entry)) return [];
  return entry
    .slice(1)
    .map((option) => (option as { selector?: string }).selector)
    .filter((selector): selector is string => typeof selector === "string");
}

describe("ramp lint coverage: is a new surface covered from day one", () => {
  it("the detector does not spin idle on an empty set, since the ramp selectors exist", () => {
    // If the selector array is empty, every universal assertion below goes green for free.
    expect(rampSelectors.length).toBeGreaterThanOrEqual(20);
    expect(rampSelectors.some((selector) => selector.includes("text-\\[[0-9.]+px"))).toBe(true);
    // Both spellings, since the ramp is `rem`: a selector set that knows only `px` leaves
    // `text-[0.8125rem]` outside every rule.
    expect(rampSelectors.some((selector) => selector.includes("text-\\[[0-9.]+rem"))).toBe(true);
  });

  it("a path that does not exist yet also receives every ramp selector", async () => {
    const uncovered: string[] = [];
    for (const futurePath of FUTURE_PATHS) {
      const config = await eslint.calculateConfigForFile(futurePath);
      const applied = new Set(selectorsFor(config));
      const missing = rampSelectors.filter((selector) => !applied.has(selector));
      if (missing.length > 0) uncovered.push(`  ${futurePath}: ${missing.length} selectors missing`);
    }

    expect(
      uncovered,
      `A path that does not exist yet is outside the ramp rule. This is exactly the defect the 2026-08-04\n` +
        `real-use trial caught: a new screen that received none of the spec.\n` +
        `Do not narrow rampCoveredGlobs in eslint.config.mjs.\n` +
        uncovered.join("\n"),
    ).toEqual([]);
  }, ESLINT_CASE_TIMEOUT_MS);

  it("probe: planting four violations in a new directory turns it red", async () => {
    const [result] = await eslint.lintText(FIELD_TRIAL_VIOLATION, { filePath: PROBE_PATH });
    const ramp = result.messages.filter((message) => message.ruleId === "no-restricted-syntax");
    // text-[13px] · rounded-[5px] · leading-[1.9] · duration-300 — four.
    expect(
      ramp.length,
      `A ramp violation planted in a new directory was not caught. A gate that always passes\n` +
        `cannot be told apart from no gate.`,
    ).toBe(4);
    expect(result.errorCount).toBeGreaterThanOrEqual(4);
  }, ESLINT_CASE_TIMEOUT_MS);

  it("probe: normal ramp values in the same place pass", async () => {
    const [result] = await eslint.lintText(RAMP_CLEAN, { filePath: PROBE_PATH });
    const ramp = result.messages.filter((message) => message.ruleId === "no-restricted-syntax");
    expect(
      ramp.map((message) => message.message),
      "a normal ramp utility is caught as a violation; a false positive is noise and noise drowns the signal.",
    ).toEqual([]);
  }, ESLINT_CASE_TIMEOUT_MS);
});

it("no file is exempt from the ramp", () => {
  expect(rampDebtExemptions, "an exempt file is read by no ramp rule; add a ramp step instead").toEqual([]);
});
