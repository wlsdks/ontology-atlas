import { createTranslator } from "use-intl";
import { describe, expect, it } from "vitest";

import type { SourceOutline } from "@/shared/lib/library/source-text-client";

import en from "../../../../../messages/en.json";
import type { SourceOutlineState } from "../../lib/sources/use-source-outline";
import { outlineRows, outlineSummary } from "./source-outline-rows";

const t = createTranslator({ locale: "en", messages: en, namespace: "library" }) as unknown as Parameters<typeof outlineRows>[1];
const outline = (over: Partial<SourceOutline>) =>
  ({ format: "md", unitCount: 0, headings: [], sheets: [], ...over }) as unknown as SourceOutline;
const ready = (value: SourceOutline): SourceOutlineState => ({ path: "a", phase: "ready", outline: value, error: null });

describe("outlineRows", () => {
  it("lists each sheet, then each heading with its address, and no count for markdown", () => {
    const result = outlineRows(outline({ headings: [{ title: "Intro", anchor: "L1" }], unitCount: 4 } as Partial<SourceOutline>), t);
    expect(result.rows).toEqual([{ text: "Intro", anchor: "L1" }]);
    expect(result.count).toBeNull();
  });

  it("counts docx paragraphs beyond its headings, and says nothing when there are none", () => {
    const docx = (unitCount: number) => outlineRows(outline({ format: "docx", unitCount, headings: [{ title: "A", anchor: "h:a" }] } as Partial<SourceOutline>), t);
    expect(docx(4).count).toBe(t("source.outline.paragraphs", { count: 3 }));
    expect(docx(1).count).toBeNull();
  });

  it("counts csv records over every unit", () => {
    expect(outlineRows(outline({ format: "csv", unitCount: 12 }), t).count).toBe(t("source.outline.records", { count: 12 }));
  });
});

describe("outlineSummary", () => {
  it("blames the format only when Atlas has no text for it, not a readable file with no text or no heading", () => {
    const sentence = (over: Partial<SourceOutline>) => outlineSummary(ready(outline(over)), t).sentence;
    expect(sentence({ format: "pdf" })).toBe("unreadable");
    expect(sentence({ format: "binary" })).toBe("unreadable");
    expect(sentence({ format: "text", unitCount: 0 })).toBe("empty");
    expect(sentence({ format: "csv", unitCount: 0 })).toBe("empty");
    expect(sentence({ format: "text", unitCount: 3 })).toBe("noHeadings");
    expect(sentence({ format: "docx", unitCount: 11 })).toBe("noHeadings");
    expect(sentence({ format: "csv", unitCount: 3 })).toBeNull();
  });

  it("says a file was read only partway, whatever was listed, and not that it has no headings", () => {
    const headings = [{ title: "A", anchor: "h:a" }];
    expect(outlineSummary(ready(outline({ format: "docx", unitCount: 3, stopped: true })), t).sentence).toBe("stopped");
    expect(outlineSummary(ready(outline({ format: "docx", unitCount: 3, headings, stopped: true })), t)).toMatchObject({ rows: [{ text: "A" }], sentence: "stopped" });
  });

  it("says nothing of its own while reading or after a failed read", () => {
    expect(outlineSummary({ path: "a", phase: "reading", outline: null, error: null }, t)).toEqual({ rows: [], count: null, sentence: null });
    expect(outlineSummary({ path: "a", phase: "failed", outline: null, error: "source-damaged" }, t)).toEqual({ rows: [], count: null, sentence: null });
  });
});
