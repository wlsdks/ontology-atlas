import { FileText } from "lucide-react";
import { useState } from "react";
import { useTranslations } from "use-intl";

import type { RoundPassEntry } from "@/entities/library-round";
import { runFileAddress } from "@/features/library-rounds";
import { Chip } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { Link } from "@/shared/ui/routing/link";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

/** Groups drawn before the button for the rest: an import can change every source at once. */
const SOURCES_SHOWN = 5;

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const slugOf = (path: string) => path.replace(/\.md$/, "");

export const pagesWritten = (entry: RoundPassEntry) => entry.written.filter((path) => path.startsWith("wiki/"));

/** The pages whose source changed and that this run did not write again. */
export function pagesToReview(entry: RoundPassEntry): string[] {
  const written = new Set(pagesWritten(entry).map(slugOf));
  return entry.stale.filter((slug) => !written.has(slug));
}

/** What changed and what it asks for, in one sentence without links; null when the run found nothing changed. */
export function useChangedLead(): (entry: RoundPassEntry) => { sentence: string; /** For one narrow line: the count, then the cause. */ short: string } | null {
  const t = useTranslations("library.rounds.ledger");
  return (entry) => {
    const count = pagesToReview(entry).length;
    if (count === 0) return null;
    const sources = entry.changedSources ?? [];
    if (sources.length === 0) return { sentence: t("changedUnnamed", { count }), short: t("changedUnnamed", { count }) };
    if (sources.length > 1) {
      const values = { sources: sources.length, count };
      return { sentence: t("changedMany", values), short: t("changedManyShort", values) };
    }
    const name = fileName(sources[0]!.path);
    return { sentence: t.markup("changedOne", { name, count, source: (words) => words }), short: t("changedOneShort", { name, count }) };
  };
}

export function FileChip({ path, label }: { path: string; label: string }) {
  const t = useTranslations("library.rounds");
  const isSource = path.startsWith("sources/");
  return (
    <Link {...runFileAddress(path)} data-round-chip="" title={isSource ? path : undefined}
      aria-label={isSource ? t("ledger.openSource", { source: label }) : t("since.openPage", { page: label })}
      className={controlClass({ shape: "chip", size: "sm", tone: "secondary", hoverSurface: "lift", hoverInk: "strong", hoverBorder: "strong", className: "min-w-0 max-w-full" })}>
      <FileText size={ICON_SIZE.sm} className="flex-none" aria-hidden />
      <span className="min-w-0 truncate">{label}</span>
    </Link>
  );
}

function SourceLink({ path }: { path: string }) {
  const t = useTranslations("library.rounds.ledger");
  return (
    <Link {...runFileAddress(path)} data-changed-source={path} title={path} aria-label={t("openSource", { source: fileName(path) })}
      className={controlClass({ shape: "link", size: "lg", tone: "accent", className: "inline break-all text-left" })}>
      {fileName(path)}
    </Link>
  );
}

/** The run's cause first: the source that changed, by name, or how many did. */
export function ChangedLead({ entry }: { entry: RoundPassEntry }) {
  const t = useTranslations("library.rounds.ledger");
  const lead = useChangedLead()(entry);
  const sources = entry.changedSources ?? [];
  const only = sources.length === 1 ? sources[0]! : null;
  const count = pagesToReview(entry).length;
  const values = only ? { name: fileName(only.path), count, source: () => <SourceLink path={only.path} /> } : null;
  const text = values ? t.rich(count > 0 ? "changedOne" : "changedOneWritten", values)
    : lead?.sentence ?? (sources.length > 0 ? t("changedManyWritten", { sources: sources.length }) : null);
  return text ? <p data-testid="round-ledger-cause" className="mt-1 break-keep text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{text}</p> : null;
}

/** The pages to review, under the source each rests on when several changed. */
export function ChangedPages({ entry, pageTitle }: { entry: RoundPassEntry; pageTitle: (slug: string) => string }) {
  const t = useTranslations("library.rounds.ledger");
  const [showsAll, setShowsAll] = useState(false);
  const waiting = pagesToReview(entry);
  const isWaiting = new Set(waiting);
  const groups = (entry.changedSources ?? [])
    .map(({ path, pages }) => ({ path, pages: pages.filter((slug) => isWaiting.has(slug)) }))
    .filter(({ pages }) => pages.length > 0);
  const chips = (slugs: readonly string[]) => slugs.map((slug) => <FileChip key={slug} path={slug} label={pageTitle(slug)} />);
  if ((entry.changedSources ?? []).length < 2) return waiting.length > 0 ? <div className="mt-2 flex flex-wrap gap-1.5">{chips(waiting)}</div> : null;
  const shown = showsAll ? groups : groups.slice(0, SOURCES_SHOWN);
  return (
    <div className="mt-3 flex flex-col gap-3">
      {shown.map(({ path, pages }) => (
        <div key={path} data-testid="round-ledger-source-group" className="min-w-0">
          <SourceLink path={path} />
          <div className="mt-1 flex flex-wrap gap-1.5">{chips(pages)}</div>
        </div>
      ))}
      {groups.length > shown.length ? (
        <Chip size="md" hoverInk="strong" hoverSurface="lift" className="self-start" onClick={() => setShowsAll(true)}>
          {t("moreSources", { count: groups.length - shown.length })}
        </Chip>
      ) : null}
    </div>
  );
}
