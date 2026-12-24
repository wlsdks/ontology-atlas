import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Blocks decorative arrows at the end of a label. Mid-sentence arrows are data (path, order,
 * causation), so only the end of a string is checked. See `docs/DESIGN-SYSTEM.md`.
 */

/** A decorative arrow at the end of a label. Mid-sentence is not in scope. */
const TRAILING_ARROW = /[→↗➜⟶»]\s*$/;

const LOCALES = ["ko", "en"] as const;

interface Offence {
  locale: string;
  path: string;
  value: string;
}

function collectStrings(node: unknown, path: string, out: Array<[string, string]>): void {
  if (typeof node === "string") {
    out.push([path, node]);
    return;
  }
  if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      collectStrings(value, path ? `${path}.${key}` : key, out);
    }
  }
}

describe("label decoration — an arrow only when it carries information", () => {
  it("no i18n string ends with a decorative arrow", () => {
    const offences: Offence[] = [];
    let scanned = 0;

    for (const locale of LOCALES) {
      const raw = readFileSync(join(process.cwd(), "messages", `${locale}.json`), "utf8");
      const strings: Array<[string, string]> = [];
      collectStrings(JSON.parse(raw), "", strings);
      scanned += strings.length;

      for (const [path, value] of strings) {
        if (TRAILING_ARROW.test(value)) offences.push({ locale, path, value });
      }
    }

    // The gate proves itself alive — if parsing breaks and reads 0 items, this
    // assertion fails first rather than reporting "no violations". (In 2026-07 a gate
    // of the same kind silently passed everything after an external process failed.)
    expect(scanned).toBeGreaterThan(1000);

    const report = offences
      .map((o) => `  ${o.locale}: ${o.path} = ${JSON.stringify(o.value)}`)
      .join("\n");
    expect(
      offences,
      offences.length === 0
        ? ""
        : `A decorative arrow at the end of a label adds no information. Delete it and keep the label.\n` +
            `An arrow inside a sentence (path, order, causality) is data and is allowed.\n${report}`,
    ).toEqual([]);
  });

  it("the gate really catches violations", () => {
    // If this regex is neutered the test above passes forever, so the predicate itself
    // is pinned.
    expect(TRAILING_ARROW.test("지도에서 열기 →")).toBe(true);
    expect(TRAILING_ARROW.test("Open →")).toBe(true);
    expect(TRAILING_ARROW.test("열기 ↗")).toBe(true);
    // Mid-sentence is data — it must not be caught.
    expect(TRAILING_ARROW.test("{source} → {target}")).toBe(false);
    expect(TRAILING_ARROW.test("오래된 → 최근 순")).toBe(false);
    expect(TRAILING_ARROW.test("설정 → Developer 에서 등록")).toBe(false);
  });

  /**
   * A JSX external-link glyph must declare itself with `data-external-link-marker`, and an arrow is
   * decoration when the parent closing tag follows it; a following sibling means a mid-sentence arrow.
   */
  const DECORATIVE_GLYPH_NODE = /<([A-Za-z][\w.]*)\b([^<>]*)>\s*[↗➜⟶»]\s*</g;
  /** An element whose entire content is a single arrow — what follows decides whether it is mid-sentence or trailing. */
  const LONE_ARROW_NODE = /<([A-Za-z][\w.]*)\b([^<>]*)>\s*([→↗➜⟶»])\s*<\/\1\s*>/g;
  const EXTERNAL_MARKER = "data-external-link-marker";

  /** If the first non-whitespace that follows is the parent's closing tag, the arrow is at the end of a label. */
  function isTrailingArrow(source: string, endIndex: number): boolean {
    return source.slice(endIndex).replace(/^\s+/, "").startsWith("</");
  }

  const sources = readdirSync(join(process.cwd(), "src"), { recursive: true })
    .map(String)
    .filter((file) => file.endsWith(".tsx") && !/\.(?:test|spec)\./.test(file))
    .map((file) => ({ file: `src/${file}`, source: readFileSync(join(process.cwd(), "src", file), "utf8") }));

  it("reads the product's screens, so a scan below cannot pass over nothing", () => {
    expect(sources.length).toBeGreaterThan(100);
  });

  it("JSX markup also has no undeclared decorative arrow", () => {
    const offences: string[] = [];
    for (const { file, source } of sources) {
      for (const match of source.matchAll(DECORATIVE_GLYPH_NODE)) {
        if (match[2].includes(EXTERNAL_MARKER)) continue;
        const line = source.slice(0, match.index).split("\n").length;
        offences.push(`  ${file}:${line} — <${match[1]}>`);
      }
    }

    expect(
      offences,
      offences.length === 0
        ? ""
        : `A decorative arrow baked into markup. For a link that moves within the app, delete it: the label\n` +
            `already says where it goes and the control already says it can be pressed. For a link that leaves\n` +
            `the app, put it **before** the label and declare it with ${EXTERNAL_MARKER}.\n${offences.join("\n")}`,
    ).toEqual([]);
  });

  it("no arrow element is attached to the end of a label (a mid-text data arrow passes)", () => {
    const offences: string[] = [];
    for (const { file, source } of sources) {
      for (const match of source.matchAll(LONE_ARROW_NODE)) {
        if (match[2].includes(EXTERNAL_MARKER)) continue;
        if (!isTrailingArrow(source, match.index + match[0].length)) continue;
        const line = source.slice(0, match.index).split("\n").length;
        offences.push(
          `  ${file}:${line} — <${match[1]}>${match[3]}`,
        );
      }
    }

    expect(
      offences,
      offences.length === 0
        ? ""
        : `An arrow at the end of a label adds no information: delete it and keep the label.\n` +
            `An arrow inside a sentence ({a} → {b}) is data and passes.\n${offences.join("\n")}`,
    ).toEqual([]);
  });

  /** Whether each marker's own link, the last `<a` or `<Link` opened before it, leaves the app. */
  function markersOnExternalLinks(source: string): boolean {
    return [...source.matchAll(new RegExp(EXTERNAL_MARKER, "g"))].every((marker) => {
      const link = [...source.slice(0, marker.index).matchAll(/<(?:a|Link)\b/g)].at(-1);
      return link !== undefined && source.slice(link.index, marker.index).includes('target="_blank"');
    });
  }

  it("a declared external-link marker sits only on links that really leave the app", () => {
    const offences = sources.filter(({ source }) => !markersOnExternalLinks(source)).map(({ file }) => file);
    expect(offences, `${EXTERNAL_MARKER} belongs inside a target="_blank" link`).toEqual([]);
  });

  it("the marker gate judges the link the marker is in, not the rest of the file", () => {
    const inApp = '<Link to="/topology"><span data-external-link-marker>↗</span>{label}</Link>';
    const leaves = '<a href="https://x" target="_blank"><span data-external-link-marker>↗</span>{label}</a>';
    expect(markersOnExternalLinks(inApp)).toBe(false);
    expect(markersOnExternalLinks(leaves)).toBe(true);
    expect(markersOnExternalLinks(leaves + inApp)).toBe(false);
    expect(markersOnExternalLinks('<Link to="/topology">{label}</Link>')).toBe(true);
  });

  it("the JSX gate really catches violations", () => {
    const probe = [
      '<span aria-hidden="true" className="text-label">',
      "  ↗",
      "</span>",
      '<span data-external-link-marker aria-hidden="true">↗</span>',
      '<span className="mx-1.5">→</span>',
    ].join("\n");

    const hits = [...probe.matchAll(DECORATIVE_GLYPH_NODE)];
    // Catches only the one undeclared ↗; a declared ↗ and a mid-sentence data arrow →
    // both pass.
    expect(hits).toHaveLength(2);
    expect(hits.filter((hit) => !hit[2].includes(EXTERNAL_MARKER))).toHaveLength(1);
  });

  /**
   * Probe — proves the widened reach actually catches, with one violating line and
   * one clean line. Only when this passes does the scan's 0 above mean "no
   * violations".
   */
  it("the trailing-position gate really catches violations and lets mid-text go", () => {
    // Violation — the studio save button really had this shape.
    const violation = [
      "<button>",
      "  {labels.save}",
      '  <span className="opacity-75">→</span>',
      "</button>",
    ].join("\n");
    // Clean — a mid-sentence arrow carrying a path.
    const legit = [
      "<span>",
      "  {pair.fromTitle}",
      '  <span className="mx-1.5">→</span>',
      "  {pair.toTitle}",
      "</span>",
    ].join("\n");

    const trailingHits = (source: string) =>
      [...source.matchAll(LONE_ARROW_NODE)].filter((hit) =>
        isTrailingArrow(source, hit.index + hit[0].length),
      );

    expect(trailingHits(violation)).toHaveLength(1);
    expect(trailingHits(legit)).toHaveLength(0);
    // A declared external-link marker passes even in trailing position (the
    // leading-position rule belongs to the gate above).
    expect(
      trailingHits('<a>{label}<span data-external-link-marker>↗</span></a>').filter(
        (hit) => !hit[2].includes(EXTERNAL_MARKER),
      ),
    ).toHaveLength(0);
  });
});
