import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { useTranslations } from "use-intl";

import { OPENED_FROM_WIKI, docsVaultAddress } from "@/entities/docs-vault";
import { topologyReturnAddress } from "@/entities/knowledge-graph";
import type { DomainOpenLines, OpenLine } from "@/shared/contract/vault";
import { cn } from "@/shared/lib/cn";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { headingAnchorSlug } from "@/shared/lib/vault-document/heading-anchor";
import { AuthoredText } from "@/shared/ui/authored-text/authored-text";
import { RowList } from "@/shared/ui/controls/row-list";
import { textPressClass } from "@/shared/ui/controls/text-press";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { Link } from "@/shared/ui/routing/link";

import { columnFrom, domainKey } from "../../model/sources/open-lines-column";
import { EmptyFolderPanes, ListGroup, rowClass } from "./EmptyFolderPanes";
import { SourceAsk } from "./SourceAsk";

type LibraryT = ReturnType<typeof useTranslations<"library">>;

/** Lines drawn at once, and added each time their end comes near. */
const STEP = 60;
/** How far under the top edge a domain's name still counts as passed: the height of a name and its air. */
const PASSED_PX = 72;

/** The domain the column begins at, and the one being read in it. */
interface Place {
  root: string;
  reading: string;
}

/** What the folder's documents say they do not know, by domain, under the request for a file that answers it. */
export function OpenLines({ domains, vaultScope, over, says, note, press, aside, t }: {
  domains: readonly DomainOpenLines[];
  vaultScope: string;
  over: boolean;
  says: ReactNode;
  note: ReactNode;
  press: ReactNode;
  aside: ReactNode;
  t: LibraryT;
}) {
  const [place, setPlace] = useArrivalMemory<Place | null>(`library-open-lines:${vaultScope}`, null);
  const find = (key: string | undefined) => domains.find((one) => domainKey(one) === key);
  const root = find(place?.root) ?? domains[0]!;
  const reading = find(place?.reading) ?? root;
  const rootKey = domainKey(root);
  const readingKey = domainKey(reading);

  const [reach, setReach] = useState(STEP);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const { shown, hasMore } = columnFrom(domains, rootKey, reach);
  const listRef = useRef<HTMLUListElement | null>(null);

  const choose = (key: string) => {
    scroller?.scrollTo({ top: 0, behavior: "instant" });
    setReach(STEP);
    setPlace({ root: key, reading: key });
  };

  /* Scrolling past a domain's name chooses it in the list. */
  useEffect(() => {
    if (!scroller) return;
    const follow = () => {
      const edge = scroller.getBoundingClientRect().top + PASSED_PX;
      let passed = rootKey;
      for (const name of scroller.querySelectorAll<HTMLElement>("[data-domain-name]")) {
        if (name.getBoundingClientRect().top > edge) break;
        passed = name.dataset.domainName!;
      }
      if (passed === readingKey) return;
      setPlace({ root: rootKey, reading: passed });
      [...(listRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])]
        .find((row) => row.dataset.row === passed)
        ?.scrollIntoView({ block: "nearest" });
    };
    scroller.addEventListener("scroll", follow, { passive: true });
    return () => scroller.removeEventListener("scroll", follow);
  }, [scroller, rootKey, readingKey, setPlace]);

  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const end = endRef.current;
    if (!scroller || !end || !hasMore) return;
    // One screen ahead, so the end is not seen.
    const near = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setReach((lines) => lines + STEP);
    }, { root: scroller, rootMargin: "0px 0px 100% 0px" });
    near.observe(end);
    return () => near.disconnect();
  }, [scroller, hasMore, reach, rootKey]);

  const nameOf = (group: DomainOpenLines) => group.domain?.name ?? t("openLines.noDomain");
  const total = domains.reduce((sum, group) => sum + group.lines.length, 0);
  const groupId = useId();
  const countOf = (group: DomainOpenLines) => t("openLines.count", { count: group.lines.length });

  return (
    <EmptyFolderPanes
      title={t("openLines.title")}
      body={t("openLines.body")}
      listName="unknowns"
      count={total}
      listScrollKey={`library-open-lines-list:${vaultScope}`}
      scrollKey={`library-open-lines-text:${vaultScope}`}
      scroller={setScroller}
      textName={nameOf(reading)}
      list={(
        <>
          <ListGroup id={groupId} count={total}>{t("openLines.group")}</ListGroup>
          <RowList ref={listRef} label={t("openLines.group")} testId="library-open-domains" onWalk={(row) => choose(row.dataset.row!)}>
            {domains.map((group) => {
              const key = domainKey(group);
              const isOpen = key === readingKey;
              return (
                <li key={key} className="flex min-w-0">
                  <button
                    type="button"
                    data-row={key}
                    aria-current={isOpen || undefined}
                    aria-label={`${nameOf(group)}, ${countOf(group)}`}
                    tabIndex={isOpen ? 0 : -1}
                    title={nameOf(group)}
                    onClick={() => choose(key)}
                    className={rowClass(isOpen)}
                  >
                    <DomainMark group={group} />
                    <span className={cn("min-w-0 flex-1 truncate text-body-lg leading-body font-[var(--font-weight-signature)]", isOpen ? "text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-secondary)]")}>{nameOf(group)}</span>
                    <span className="shrink-0 text-label tabular-nums text-[color:var(--color-text-tertiary)]">{group.lines.length}</span>
                  </button>
                </li>
              );
            })}
          </RowList>
        </>
      )}
      head={(
        <>
          <DomainMark group={reading} />
          <h2 data-testid="library-open-reading" className="min-w-0 truncate text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{nameOf(reading)}</h2>
          <span className="shrink-0 text-label tabular-nums text-[color:var(--color-text-tertiary)] @max-fold/page:hidden">{countOf(reading)}</span>
          {reading.domain ? (
            <Link {...topologyReturnAddress(reading.domain.slug)} data-testid="library-open-on-map" className={textPressClass({ className: "ml-auto" })}>{t("openLines.onMap")}</Link>
          ) : null}
        </>
      )}
    >
      <SourceAsk title={t(over ? "start.drop.over" : "openLines.ask")} says={says} press={press} note={note ?? t("openLines.note")} aside={aside} />
      <div data-testid="library-open-lines">
        {shown.map((group, index) => (
          <section key={domainKey(group)} aria-label={nameOf(group)} className={cn(index > 0 && "mt-7 border-t border-[color:var(--color-divider)] pt-4.5")}>
            {index === 0 ? (
              <h3 className="break-keep text-balance text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                {group.domain ? t("openLines.heading", { domain: group.domain.name }) : t("openLines.headingNone")}
              </h3>
            ) : (
              <h3 data-domain-name={domainKey(group)} className="flex items-center gap-2.5 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                <DomainMark group={group} />
                <span className="min-w-0 truncate">{nameOf(group)}</span>
              </h3>
            )}
            <ul className="mt-3 flex flex-col gap-4">
              {group.lines.map((line) => <Line key={`${line.slug}:${line.line}`} line={line} />)}
            </ul>
          </section>
        ))}
        {hasMore ? <div ref={endRef} aria-hidden className="h-px" /> : null}
      </div>
    </EmptyFolderPanes>
  );
}

/** The map's own mark, whose inks are made for the darker canvas: on the sheet it takes the brightest line and no ground. */
function DomainMark({ group }: { group: DomainOpenLines }) {
  return <span className="flex size-4 shrink-0 [--map-node-fill-domain:transparent] [--map-node-stroke-domain:var(--map-node-stroke-project)]">{group.domain ? <OntologyMapKindGlyph kind="domain" size={16} /> : null}</span>;
}

/** The document's own words, which open it at the section they stand in: Documents has no address for a line. */
function Line({ line }: { line: OpenLine }) {
  return (
    <li>
      <Link
        {...docsVaultAddress({ slug: line.slug, hash: headingAnchorSlug(line.section), via: OPENED_FROM_WIKI })}
        className="group block rounded-chip focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--color-indigo-focus-ring)]"
      >
        <span className="block break-keep text-reading text-[color:var(--color-text-secondary)] transition-colors [overflow-wrap:anywhere] group-hover:text-[color:var(--color-text-primary)]">
          <AuthoredText text={line.statement} codeClassName="font-mono text-body-lg" />
        </span>
        <span className="block text-label text-[color:var(--color-text-tertiary)]">{line.concept}</span>
      </Link>
    </li>
  );
}
