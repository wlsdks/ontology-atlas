import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_CATEGORIES } from "@/entities/category";
import { DEFAULT_STATUSES } from "@/entities/status";
import { routing } from "@/i18n/routing";
import { pickTaxonomyLabel } from "@/shared/lib/locale-text/taxonomy-label";

/**
 * Two layers: every default taxonomy entry carries labels for both locales, and call sites never
 * read `.label` directly; `TaxonomyProvider` is the one place that picks a label.
 */

const HANGUL = /[ㄱ-ㆎ가-힣]/;
const SRC_DIR = path.join(process.cwd(), "src");

/** Where a label is chosen — the only place allowed to read `.label` directly. */
const RESOLVER_PATHS = [
  path.join("src", "features", "taxonomy"),
  path.join("src", "entities", "category"),
  path.join("src", "entities", "status"),
  path.join("src", "shared", "lib", "locale-text", "taxonomy-label.ts"),
];

/**
 * The shape of reading a label straight off a taxonomy entry. The defective code
 * looked exactly like this: `category.label`, `status.label`. The identifier is
 * restricted to the taxonomy names so `.label` in other domains (edge labels,
 * document row labels, …) is not caught.
 */
const DIRECT_LABEL_READ = /\b(category|status)\.label\b/g;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules") continue;
      collectSourceFiles(full, acc);
    } else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

describe("taxonomy labels — both language areas are present, and there is one place to choose", () => {
  it("every default has its own label in every routing locale, and only the Korean one is Hangul", () => {
    expect(DEFAULT_CATEGORIES.length).toBeGreaterThan(0);
    expect(DEFAULT_STATUSES.length).toBeGreaterThan(0);
    for (const entry of [...DEFAULT_CATEGORIES, ...DEFAULT_STATUSES]) {
      const own: Record<string, string | undefined> = { ...entry.labels, ko: entry.label, en: entry.labelEn };
      for (const locale of routing.locales) {
        const where = `${entry.id} / ${locale}`;
        expect(own[locale]?.trim(), `${where} has no label of its own, so another language shows`).toBeTruthy();
        expect(pickTaxonomyLabel(entry, locale), where).toBe(own[locale]);
        expect(HANGUL.test(own[locale]!), where).toBe(locale === "ko");
      }
    }
  });

  it("call sites do not read the `.label` of a taxonomy entry directly", () => {
    const files = collectSourceFiles(SRC_DIR);
    expect(files.length).toBeGreaterThan(20);

    const violations: string[] = [];
    for (const file of files) {
      const rel = path.relative(process.cwd(), file);
      if (RESOLVER_PATHS.some((allowed) => rel.startsWith(allowed))) continue;

      const source = stripComments(readFileSync(file, "utf8"));
      for (const match of source.matchAll(DIRECT_LABEL_READ)) {
        violations.push(`${rel}: ${match[0]}`);
      }
    }

    expect(
      violations,
      `Taxonomy labels are read only through TaxonomyProvider's categoryLabel/statusLabel; ` +
        `reading them directly ignores the screen language:\n${violations.join("\n")}`,
    ).toEqual([]);
  });
});
