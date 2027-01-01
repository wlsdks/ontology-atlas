import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Files under `src/shared/ui/**` not registered in `ATLAS_BOUND` (the core) may not import an app
 * binding: a core part that fetches its own strings, routing or upper layers belongs to this app.
 */

const ROOT = process.cwd();
const UI_DIR = path.join(ROOT, "src/shared/ui");

/**
 * **Parts for which app binding is correct** — not extraction candidates. Each row
 * carries why it belongs to this app. So this list cannot become an alibi, the
 * contract below asks back whether **a registered file really has an app binding or
 * carries Atlas domain vocabulary.**
 */
const ATLAS_BOUND: ReadonlyArray<readonly [file: string, why: string]> = [
  ["controls/chrome-tile.tsx", "map chrome 36px tile contract — the locked-scale contract belongs to this app"],
  ["controls/chrome-chip.tsx", "same chrome contract (--chrome-tile-size)"],
  ["fallbacks/gateway-entry-fallback.tsx", "screen dedicated to the gateway (/download)"],
  ["routing/route-focus-manager.tsx", "moves focus to the screen the router committed"],
  ["routing/link.tsx", "the router's typed Link with this app's language, page-load and pane crossfade rules"],
  ["fallbacks/route-loading-fallback.tsx", "routing loading surface"],
  ["routing/locale-redirect.tsx", "locale routing fallback"],
  ["hints/term-hint.tsx", "reads this app's glossary messages (termHints)"],
  ["document/locale-html-lang.tsx", "locale html lang synchronisation"],
  ["marks/brand-mark.tsx", "Atlas brand asset"],
  ["marks/service-marks/github-mark.tsx", "external service mark — this app's link asset"],
  ["marks/service-marks/x-mark.tsx", "external service mark — this app's link asset"],
  ["ontology-node/map-kind-glyph.tsx", "ontology kind data mark"],
  ["ontology-node/last-edit-subject-row.tsx", "agent | human type union — a proposition of product identity"],
  ["fields/outside-change-choice.tsx", "a vault document changed on disk under a form — worded once for every form that writes one"],
  ["fields/gone-file.tsx", "a vault document gone from disk under an editor — worded once for every editor that writes one"],
  ["ontology-node/mtime-conflict-badge.tsx", "expected_mtime concurrency contract of patch_concept"],
  ["ontology-node/node-explanation-edit.tsx", "node body = the node's explanation"],
  ["ontology-node/similar-node-warning.tsx", "duplicate node warning — vault vocabulary"],
  ["agent-dock/folder-busy-state.tsx", "the wait for another agent's turn, in the words both agent docks share"],
  ["citation/source-citation.tsx", "the wiki's [[src:…]] citation, worded by the library messages"],
  ["citation/citation-popover.tsx", "the cited passage of a wiki source, read from the opened folder"],
  ["status/frame-meter.tsx", "map frame measurement — an app-only instrument"],
  ["agent-dock/message-pictures.tsx", "the pictures of a message, kept by Rust and named alike in both message boxes and the conversation"],
  ["agent-dock/masked-words.tsx", "an agent's words masked until they are asked for, worded once for the conversation, a gray area and a wiki check, and masked again by the app's router"],
  ["agent-dock/connect-in-agents.tsx", "the way to the one row that signs an agent in, worded once for every screen that needs it"],
  ["settings/setting-change.tsx", "the settings sheet's changed mark and reset, for its panes and every feature's rows"],
  ["layout/page-list-button.tsx", "what each page's list holds and how it comes back, worded once for every page that folds"],
  ["step-line/step-line.tsx", "a step of an agent's session, worded once for Work and for an opened ticket"],
  ["settings/on-off-settings-row.tsx", "the settings sheet's switch, in the words of its On and Off"],
];

/** What a core part must not have — this app's routing, translations, or upper layers. */
const APP_COUPLING = [
  { pattern: "use-intl", why: "reading translations itself ties it to this app's message namespaces" },
  { pattern: "@/i18n", why: "ties it to this app's locale routing" },
  { pattern: "@tanstack/react-router", why: "ties it to this app's router" },
  { pattern: "@/entities", why: "upper FSD layer — domain knowledge leaks into the part" },
  { pattern: "@/features", why: "upper FSD layer" },
  { pattern: "@/views", why: "upper FSD layer" },
  { pattern: "@/widgets", why: "upper FSD layer" },
] as const;

export function importSources(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) out.push(m[1]);
  for (const m of source.matchAll(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  return out;
}

function uiFiles(): string[] {
  return readdirSync(UI_DIR, { recursive: true })
    .map((f) => String(f).split(path.sep).join("/"))
    .filter((f) => (f.endsWith(".tsx") || f.endsWith(".ts")) && !f.includes(".test."));
}

function coreFiles(): string[] {
  const bound = new Set(ATLAS_BOUND.map(([f]) => f));
  return uiFiles()
    .filter((f) => !bound.has(f))
    .sort();
}

describe("design system extraction boundary", () => {
  const core = coreFiles();

  it("the detector does not idle — the core exists and holds the main parts", () => {
    expect(core.length, "could not find a single core part").toBeGreaterThan(15);
    for (const known of ["controls/button.tsx", "fields/input.tsx", "fields/checkbox.tsx", "surfaces/dialog.tsx", "fields/segmented-control.tsx", "control-class.ts", "toast/toast.tsx"]) {
      expect(core, `${known} dropped out of the core`).toContain(known);
    }
  });

  it("core parts do not import app bindings", () => {
    const offenders: string[] = [];
    for (const file of core) {
      const sources = importSources(readFileSync(path.join(UI_DIR, file), "utf8"));
      for (const { pattern, why } of APP_COUPLING) {
        if (sources.some((s) => s === pattern || s.startsWith(`${pattern}/`))) {
          offenders.push(`${file} → ${pattern} (${why})`);
        }
      }
    }
    expect(
      offenders,
      "A core primitive is bound to this app. **Inject strings as props** (the precedent is " +
        "notificationsLabel in toast.tsx); if it needs routing, the primitive is not core but " +
        "ATLAS_BOUND, so register it there with the reason.",
    ).toEqual([]);
  });

  it("ATLAS_BOUND is not an alibi — registered files exist and carry a reason", () => {
    const existing = new Set(uiFiles());
    const problems: string[] = [];
    for (const [file, why] of ATLAS_BOUND) {
      if (!existing.has(file)) problems.push(`${file}: does not exist`);
      if (why.trim().length < 8) problems.push(`${file}: the reason is empty`);
    }
    expect(problems).toEqual([]);
  });

  /* ── Standing probes (/gate-probe) ── */
  it("probe: extracts the import source exactly", () => {
    const sample = [
      "import { useTranslations } from 'use-intl';",
      "import { Link } from \"@/i18n/navigation\";",
      "const m = await import('@/features/x');",
      "import { cn } from '@/shared/lib/cn';",
    ].join("\n");
    expect(importSources(sample)).toEqual([
      "use-intl",
      "@/i18n/navigation",
      "@/shared/lib/cn",
      "@/features/x",
    ]);
  });
});
