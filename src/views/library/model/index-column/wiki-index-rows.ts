import type { useTranslations } from "use-intl";

import type { LibraryWikiPage } from "@/entities/docs-vault";
import type { WikiRow, WikiRowReason } from "@/shared/lib/open-vault/library-protocol";

import type { WikiIndexItem } from "../../lib/wiki/wiki-index";
import { wikiDayText } from "./wiki-day-text";

type Translate = ReturnType<typeof useTranslations<"library">>;
/** `t` is typed against the catalogue, and a rule code is data the validator chooses. */
type RulePath = "report.rule.uncited-fact";

export function groupLabel(key: string, t: Translate): string {
  return t(`wikiIndex.group.${key as "attention"}`);
}

function reasonText(reason: WikiRowReason, t: Translate): string {
  if (reason.kind !== "rule") return t(`wikiIndex.reason.${reason.kind}`);
  const path = `report.rule.${reason.code}` as RulePath;
  return t.has(path) ? t(path) : reason.code;
}

function provenance(page: LibraryWikiPage | undefined, t: Translate): string {
  const names = page?.sourcePaths.map((path) => path.slice(path.lastIndexOf("/") + 1)) ?? [];
  return names.length === 0 ? t("wikiIndex.row.noSource") : names.join(", ");
}

/**
 * What one page row says: that a new answer waits for it, else the first reason to look at it, else its
 * sources; and when it was written.
 */
export function wikiRowText({ row, page, hasNewAnswer, nowMs, locale, t }: {
  row: WikiRow;
  /** The page the row names, for its sources and its own words; absent only while the two answers cross. */
  page: LibraryWikiPage | undefined;
  hasNewAnswer: boolean;
  nowMs: number;
  locale: string;
  t: Translate;
}): { needsLook: boolean; detail: string; date: string | null; label: string } {
  const reasons = row.reasons.map((reason) => reasonText(reason, t));
  const news = hasNewAnswer ? t("answers.band.arrived") : null;
  const detail = news ?? reasons[0] ?? provenance(page, t);
  const date = wikiDayText(row.writtenAtMs, nowMs, locale, t);
  const label = [row.title, news, page?.summary, reasons.join(", "), provenance(page, t), date].filter(Boolean).join(" · ");
  return { needsLook: reasons.length > 0, detail, date, label };
}

export function itemKey(item: WikiIndexItem): string {
  return item.type === "row" ? `${item.group}\u0000${item.row.slug}` : `${item.type}\u0000${item.group}`;
}

/** The arrival step by kind of group, so a group appearing late never shifts the others' delays. */
export function arrivalStep(group: string): number {
  return group === "attention" ? 0 : 1;
}
