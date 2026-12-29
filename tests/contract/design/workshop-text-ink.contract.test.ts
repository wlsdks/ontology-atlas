import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { composite, contrastRatio, parseColor } from "../../../scripts/lib/design/contrast.mjs";
import { readGlobalCss } from "../../../scripts/lib/design/global-css.mjs";

/**
 * Workshop's text inks (`docs/specs/2026-12-09-workshop-tower.md`, "Readability floors"): no text
 * in Workshop's paths uses the caption step or quaternary ink, which stays a mark ink (pips, hollow
 * dots, lines); its forms paint only tokens; and danger words use their own token, at least 7:1 on
 * a panel of the sheet, while the global danger text stays as it is.
 */

const ROOT = process.cwd();
const WORKSHOP_ROOTS = ["src/views/work-status", "src/views/this-computer", "src/widgets/work-monitor", "src/shared/ui/measure"];
const WORKSHOP_PREFIXES = [{ parent: "src/widgets", prefix: "workshop-" }, { parent: "src/features", prefix: "workshop-" }];
/** Folders whose drawing must paint only tokens: the forms, the toolbar and the worktrees' squares. */
const FORM_ROOTS = ["src/shared/ui/measure", "src/views/work-status/ui/bar", "src/widgets/work-monitor/ui/bar", "src/views/work-status/ui/worktrees"];
/** Utilities that paint a mark, where quaternary ink is allowed. */
const MARK_UTILITIES = new Set(["fill", "stroke", "bg", "border", "outline", "divide"]);
/** The global danger text's value, which this work must not change. */
const DANGER_TEXT = "#f09090";
const TEXT_FLOOR = 7;
/** Quiet words beside them, which a longer read may fall to. */
const QUIET_FLOOR = 6;

const isSource = (file: string) => /\.(ts|tsx|css)$/.test(file) && !/\.test\.tsx?$/.test(file);

function filesUnder(relative: string): string[] {
  const absolute = path.join(ROOT, relative);
  let entries: string[];
  try {
    entries = readdirSync(absolute);
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const child = path.join(relative, entry);
    return statSync(path.join(ROOT, child)).isDirectory() ? filesUnder(child) : isSource(child) ? [child] : [];
  });
}

function workshopFiles(): string[] {
  const prefixed = WORKSHOP_PREFIXES.flatMap(({ parent, prefix }) =>
    readdirSync(path.join(ROOT, parent)).filter((name) => name.startsWith(prefix)).map((name) => `${parent}/${name}`),
  );
  return [...WORKSHOP_ROOTS, ...prefixed].flatMap(filesUnder);
}

/** Each place the text uses the caption step or quaternary as a text ink, as `file: snippet`. */
function textInkFindings(file: string, text: string): string[] {
  const findings: string[] = [];
  for (const match of text.matchAll(/(?:--text-caption|\btext-caption\b|\bleading-caption\b)/g)) findings.push(`${file}: ${match[0]}`);
  for (const match of text.matchAll(/(?:([a-z]+)-\[color:)?var\(--color-text-quaternary\)/g)) {
    const utility = match[1];
    if (!utility || !MARK_UTILITIES.has(utility)) findings.push(`${file}: ${match[0]}`);
  }
  return findings;
}

/** Each colour a form writes as a literal instead of a token. */
function literalColourFindings(file: string, text: string): string[] {
  const findings: string[] = [];
  for (const match of text.matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|color-mix)\(/gi)) findings.push(`${file}: ${match[0]}`);
  for (const match of text.matchAll(/\b(?:fill|stroke|color)=["']([^"']+)["']/g)) {
    if (match[1] !== "none" && match[1] !== "currentColor") findings.push(`${file}: ${match[0]}`);
  }
  return findings;
}

function tokenColour(css: string, name: string): number[] {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(css);
  if (!match) throw new Error(`${name} is not declared in app/styles`);
  const value = match[1].trim();
  if (value.startsWith("var(")) return tokenColour(css, value.slice(4, -1).trim());
  const parsed = parseColor(value);
  if (!parsed) throw new Error(`${name} (${value}) is not a colour`);
  return parsed;
}

describe("Workshop text inks", () => {
  const files = workshopFiles();

  it("reads Workshop's source, so a green result is not an empty one", () => {
    expect(files.some((file) => file.startsWith("src/shared/ui/measure/"))).toBe(true);
    expect(files.some((file) => file.startsWith("src/views/work-status/"))).toBe(true);
  });

  it("uses no caption step and no quaternary text ink in Workshop's paths", () => {
    const findings = files.flatMap((file) => textInkFindings(file, readFileSync(path.join(ROOT, file), "utf8")));
    expect(findings, "Workshop text is at least 11.5 px and tertiary ink or brighter; quaternary only marks").toEqual([]);
  });

  it("paints the forms, the toolbar and the worktrees only with tokens", () => {
    const forms = files.filter((file) => FORM_ROOTS.some((root) => file.startsWith(`${root}/`)));
    const findings = forms.flatMap((file) => literalColourFindings(file, readFileSync(path.join(ROOT, file), "utf8")));
    expect(findings, "a colour in a form goes through a token").toEqual([]);
  });

  it("gives danger words their own token at 7:1 on a panel of the sheet and leaves the global danger text as it is", () => {
    const css = readGlobalCss();
    const panel = tokenColour(css, "--sheet-panel");
    const ratio = (name: string) => contrastRatio(composite(tokenColour(css, name) as never, panel as never), panel as never);
    expect(ratio("--workshop-act-text")).toBeGreaterThanOrEqual(TEXT_FLOOR);
    for (const ink of ["--color-text-tertiary", "--color-status-warning"]) expect(ratio(ink), ink).toBeGreaterThanOrEqual(QUIET_FLOOR);
    expect(/--color-danger-text:\s*([^;]+);/.exec(css)?.[1].trim()).toBe(DANGER_TEXT);
    expect(ratio("--color-danger-text"), "the reason the act text exists").toBeLessThan(TEXT_FLOOR);
  });

  it("probe: a planted caption, quaternary text or literal colour is caught, and a quaternary mark is not", () => {
    expect(textInkFindings("a.tsx", "className='text-caption leading-caption'")).toHaveLength(2);
    expect(textInkFindings("a.tsx", "text-[color:var(--color-text-quaternary)]")).toHaveLength(1);
    expect(textInkFindings("a.css", "color: var(--color-text-quaternary);")).toHaveLength(1);
    expect(textInkFindings("a.tsx", "stroke-[color:var(--color-text-quaternary)] fill-[color:var(--color-text-quaternary)]")).toEqual([]);
    expect(literalColourFindings("a.tsx", "<path fill=\"#f09090\" />")).toHaveLength(2);
    expect(literalColourFindings("a.tsx", "style={{ color: 'rgb(1, 2, 3)' }}")).toHaveLength(1);
    expect(literalColourFindings("a.tsx", "<path fill=\"none\" className=\"fill-[color:var(--workshop-act)]\" />")).toEqual([]);
  });
});
