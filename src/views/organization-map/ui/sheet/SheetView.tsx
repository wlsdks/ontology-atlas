import { useMemo, useState, type ReactNode, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import type { Basis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';
import { DocumentMark, lightOfMeeting, lightOfPress, lightOfWays, meetingUnit, unitOf, type MapPicking, type MapWays, type OrganizationMapControls, type OrganizationMapDocument, type UnitSheet } from '@/widgets/organization-map';

import type { Connection } from '../../model/document-panel';
import { sheetEyebrow } from '../../model/sheet/sheet-eyebrow';
import { unitHoldings } from '../../model/sheet/unit-holdings';
import type { OrganizationMapRead } from '../../model/use-organization-map-read';
import { wayCardOf } from '../../model/way-card';
import { daysSince } from '@/shared/lib/organization/today-stamp';
import { PlaceCard } from './PlaceCard';
import { SheetStage } from './SheetStage';
import { SheetWay } from './SheetWay';
import { UnitHoldings } from './UnitHoldings';

/** What the document panel takes to stand in the sheet's place instead of floating over a map. */
export interface PanelInPlace {
  /** Where the document stands, over its name. */
  eyebrow: string;
  holdings: ReactNode;
  connections: readonly Connection[];
}

/** What the page is asking while the other end of a way or a relation is picked. */
export interface SheetPick {
  testId: string;
  words: string;
  onCancel: () => void;
}

const CHOICE = controlClass({ shape: 'row', size: 'sm', hoverInk: 'strong', hoverSurface: 'lift', className: '-mx-2 min-h-7 w-[calc(100%+1rem)] gap-2 px-2 text-left text-body leading-body text-[color:var(--color-text-primary)]' });

/** The sheet with what the page knows of it: what is pressed, asked or answered becomes the light on it and the card at its right. */
export function SheetView({ sheet, rootPath, documents, read, connections, selected, panel, mapPicking, pick, onPick, ways, wayCard, relationLabel, arrivingLabel, basisWord, onSelect, onEndWay, wayHeadingRef, wayCardRef, controlsRef, areListsOpened, onListsOpened, marked }: {
  sheet: UnitSheet;
  rootPath: string | null;
  documents: ReadonlyMap<string, OrganizationMapDocument>;
  read: OrganizationMapRead;
  connections: readonly Connection[];
  selected: OrganizationMapDocument | null;
  panel: (place: PanelInPlace) => ReactNode;
  mapPicking: MapPicking | null;
  pick: SheetPick | null;
  /** The document picked as the other end, or `null` to stop. */
  onPick: (slug: string | null) => void;
  ways: MapWays | null;
  wayCard: ReturnType<typeof wayCardOf> | null;
  relationLabel: (says: string) => string;
  arrivingLabel: (says: string) => string;
  basisWord: (basis: Basis) => string;
  onSelect: (slug: string | null, via?: 'keyboard') => void;
  onEndWay: () => void;
  wayHeadingRef: Ref<HTMLHeadingElement>;
  wayCardRef: Ref<HTMLElement>;
  controlsRef: Ref<OrganizationMapControls>;
  areListsOpened: boolean;
  onListsOpened: (areOpen: boolean) => void;
  /** The document the row under the hand in Find names. */
  marked: string | null;
}) {
  const t = useTranslations('organization');
  const links = read.map.links;
  const [openKey, setOpenKey] = useArrivalMemory<string | null>(rootPath && `${rootPath}:organization-sheet-row`, null);
  /** The unit that was picked, while several of its documents could be the other end. */
  const [choosingIn, setChoosingIn] = useState<string | null>(null);
  if (choosingIn !== null && !mapPicking) setChoosingIn(null);

  const startUnit = mapPicking ? unitOf(mapPicking.from, documents) : null;
  const isRelation = mapPicking !== null && mapPicking.purpose !== 'way';
  /** What a picked unit may stand for: itself first, then what it holds, as far as the relation's types allow. */
  const choicesOf = (unit: string) => [...documents.values()].sort((a, b) => Number(b.slug === unit) - Number(a.slug === unit)).filter((document) => unitOf(document.slug, documents) === unit && document.slug !== mapPicking?.from && (!mapPicking?.joinable || mapPicking.joinable.has(document.slug)));
  const pickable = useMemo(() => {
    if (!mapPicking?.joinable) return null;
    return new Set([...mapPicking.joinable].map((slug) => unitOf(slug, documents)));
  }, [documents, mapPicking]);
  const picking = mapPicking ? {
    from: startUnit,
    chosen: choosingIn,
    canPick: (unit: string) => (isRelation ? !pickable || pickable.has(unit) : unit !== startUnit),
    showsLine: isRelation,
  } : null;

  /** Nothing but the chart joins the two, so no way is drawn. */
  const meets = ways?.ways[0] ? meetingUnit(ways.ways[0], documents) : null;
  const light = useMemo(() => {
    if (selected) return lightOfPress(selected.slug, documents, links);
    if (ways && meets !== null) return lightOfMeeting([ways.ends[0], ways.ends[1]], meets, documents);
    return ways ? lightOfWays([ways.ends[0], ways.ends[1]], ways.ways, documents, sheet.above) : null;
  }, [documents, links, meets, selected, sheet, ways]);

  const press = (unit: string | null, via?: 'keyboard') => {
    if (mapPicking) {
      if (unit === null) return onPick(null);
      if (!isRelation) return unit === startUnit ? undefined : onPick(unit);
      const choices = choicesOf(unit);
      if (choices.length === 1) return onPick(choices[0].slug);
      if (choices.length > 1) setChoosingIn(unit);
      return undefined;
    }
    if (unit !== null) {
      setOpenKey(null);
      return onSelect(unit === selected?.slug ? null : unit, via);
    }
    if (selected) return onSelect(null);
    if (ways) return onEndWay();
    return setOpenKey(null);
  };
  const open = (key: string | null) => {
    if (key !== null) {
      onSelect(null);
      if (ways) onEndWay();
    }
    setOpenKey(key);
  };

  const lateWords = (slug: string) => {
    const due = read.pastDue.find((promise) => promise.slug === slug)?.due;
    return due ? `${due}, ${t('daysLate', { count: daysSince(due) })}` : null;
  };
  const pickLine = ({ testId, words, onCancel }: SheetPick) => (
    <>
      <p role="status" className="min-w-0 flex-1 break-words text-[color:var(--color-text-primary)] [word-break:keep-all]">{words}</p>
      <button type="button" onClick={onCancel} data-testid={`${testId.replace(/-line$/u, '')}-cancel`} className={controlClass({ shape: 'chip', size: 'sm', tone: 'secondary', hoverInk: 'strong', hoverSurface: 'lift', className: 'flex-none' })}>{t('map.hand.pickCancel')}</button>
    </>
  );
  const card = (() => {
    if (pick) {
      const choices = choosingIn === null ? [] : choicesOf(choosingIn);
      const words = choosingIn === null ? pick.words : t('map.sheet.whichIn', { unit: documents.get(choosingIn)?.title ?? '' });
      return (
        <PlaceCard
          label={words}
          testId={pick.testId}
          header={pickLine({ ...pick, words })}
        >
          {choices.length > 0 ? (
            <ul data-testid="organization-sheet-choices">
              {choices.map((document) => (
                <li key={document.slug}>
                  <button type="button" data-slug={document.slug} onClick={() => onPick(document.slug)} className={CHOICE}>
                    <DocumentMark type={document.type} size={18} />
                    <span className="min-w-0 truncate">{document.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </PlaceCard>
      );
    }
    if (selected) {
      const isUnit = selected.type === 'unit';
      const holdings = isUnit ? unitHoldings(selected.slug, documents, links, read.details) : [];
      const held = new Set(holdings.map((holding) => holding.document.slug));
      return panel({
        eyebrow: sheetEyebrow(selected, documents, t(`types.${selected.type}`)),
        holdings: holdings.length > 0 ? <UnitHoldings holdings={holdings} late={lateWords} relationLabel={relationLabel} arrivingLabel={arrivingLabel} onSelect={(slug) => onSelect(slug, 'keyboard')} /> : null,
        // What the unit holds stands above, and the units over and under it on the sheet.
        connections: isUnit ? connections.filter(({ link, neighbour }) => link.differs || !(link.says === 'part_of' || (link.to === selected.slug && held.has(neighbour.slug)))) : connections,
      });
    }
    const [from, to] = [documents.get(ways?.ends[0] ?? ''), documents.get(ways?.ends[1] ?? '')];
    const titleOf = (slug: string | null) => documents.get(slug ?? '')?.title ?? '';
    return ways && wayCard && from && to ? (
      <SheetWay
        card={wayCard}
        from={from}
        to={to}
        meets={meets === null ? null : { outer: titleOf(meets), inner: [to, from].map((end) => unitOf(end.slug, documents)).includes(meets) ? titleOf(unitOf((unitOf(to.slug, documents) === meets ? from : to).slug, documents)) : null }}
        joinsNothing={links.length === 0}
        documentOf={(slug) => documents.get(slug) ?? null}
        relationLabel={relationLabel}
        basisWord={basisWord}
        onSelect={(slug) => onSelect(slug, 'keyboard')}
        onClose={onEndWay}
        headingRef={wayHeadingRef}
        cardRef={wayCardRef}
      />
    ) : null;
  })();

  return (
    <SheetStage
      sheet={sheet}
      documents={documents}
      links={links}
      read={read}
      light={light}
      card={card}
      cardKey={pick ? `pick ${choosingIn}` : selected?.slug ?? (ways ? `way ${ways.ends.join(' ')}` : null)}
      pickLine={pick && choosingIn === null ? <div data-testid={pick.testId} className="flex min-w-0 items-center gap-3 text-body leading-body">{pickLine(pick)}</div> : null}
      marked={marked}
      picking={picking}
      openKey={openKey}
      onOpen={open}
      onPress={press}
      onDescribe={(slug) => onSelect(slug, 'keyboard')}
      onLetGoOfCard={() => {
        if (pick) pick.onCancel();
        else if (selected) onSelect(null);
        else onEndWay();
      }}
      controlsRef={controlsRef}
      areListsOpened={areListsOpened}
      onListsOpened={onListsOpened}
    />
  );
}
