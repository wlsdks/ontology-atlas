import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { readProbeSources } from "../lib/probe-selectors";

/**
 * Every marker a desktop probe waits for must exist in the product or be on the retired list, whose
 * cap only falls. The Select primitive assembles `${dataTestid}-listbox` at runtime
 * (`src/shared/ui/fields/select.tsx`); the predicate knows it, so removing it turns the cap red.
 */

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");

/**
 * Cap on probe markers that no longer exist in the product. It must be what this scanner measures
 * (`.ts/.tsx/.css` only), not a count from a broader grep.
 */
const RETIRED_MARKER_CAP = 0;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(path)) out.push(path);
  }
  return out;
}

const productSource = [...walk(join(REPO_ROOT, "src")), ...walk(join(REPO_ROOT, "app"))]
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");

// `readProbeSources` concatenates `app_shell/webview_verify.rs` (the templated scripts)
// with every `src-tauri/src/app_shell/webview_verify/*.js` probe file.
const probeSource = readProbeSources(REPO_ROOT);

const huntedMarkers = [
  ...new Set([...probeSource.matchAll(/data-testid="([a-z0-9-]+)"/g)].map(([, id]) => id)),
].sort();

/**
 * The Select primitive assembles its listbox marker at runtime —
 * `data-testid={dataTestid ? \`${dataTestid}-listbox\` : undefined}`
 * (`src/shared/ui/fields/select.tsx`). So `X-listbox` counts as present only while **the
 * assembling code is alive** and the trigger `X` really exists in the source. If
 * either disappears the marker counts as missing again — when the rule itself dies,
 * the gate turns red.
 */
const LISTBOX_COMPOSITION = "`${dataTestid}-listbox`";
const presentInProduct = (id: string): boolean => {
  if (productSource.includes(id)) return true;
  const suffix = "-listbox";
  return (
    id.endsWith(suffix) &&
    productSource.includes(LISTBOX_COMPOSITION) &&
    productSource.includes(`data-testid="${id.slice(0, -suffix.length)}"`)
  );
};

const missing = huntedMarkers.filter((id) => !presentInProduct(id));

describe("desktop verification probe marker contract", () => {
  it("the probe really looks for markers — it does not pass empty-handed", () => {
    // Proves the scanner is not idling; only ever lowered to match a measurement.
    expect(
      huntedMarkers.length,
      `the probe extracted only ${huntedMarkers.length} markers it hunts for — the scanner idles`,
    ).toBeGreaterThan(30);
    expect(productSource.length, "could not read the product source").toBeGreaterThan(100_000);
  });

  it("the listbox assembly rule does not idle on an empty set", () => {
    // The target this special case judges must exist today: a probe looks for
    // `ai-local-model-listbox`, and it counts as present only through the assembly
    // rule, not as a source string. If either breaks, the special case must be deleted
    // or re-measured.
    expect(huntedMarkers).toContain("ai-local-model-listbox");
    expect(productSource.includes("ai-local-model-listbox")).toBe(false);
    expect(presentInProduct("ai-local-model-listbox")).toBe(true);
  });

  /**
   * ⚠️ **When the count falls, lower the cap with it.** Otherwise everything cleared
   * becomes headroom again — this repository's ratchet discipline.
   */
  it("probes waiting for a missing marker do not grow", () => {
    expect(
      missing.length,
      `The probes wait for ${missing.length} markers the product does not render (cap ${RETIRED_MARKER_CAP}). ` +
        `If this grew, a new probe targets DOM that is already gone:\n${missing.join(" ")}`,
    ).toBeLessThanOrEqual(RETIRED_MARKER_CAP);
  });
});
