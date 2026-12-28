import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'use-intl';
import { docColumnPxAtRoot } from '@/shared/ui/tokens/reading-measure';
import { buildOntologyMapGraph } from '../../model/folder-graph/map-adapter';
import { OntologyMap } from '../OntologyMap';
import { mapLabelText, useBodyLabelFont } from '../use-body-label-font';
import type { NearConcepts } from './near-concepts';

/** The narrowest column in which a map still names what it shows, in px, beside the document's. */
const LEAST_PX = 360;

/** Whether `pane` has room for a map beside a line of prose at its full length. */
export function useRoomForMap(pane: RefObject<HTMLElement | null>): boolean {
  const [hasRoom, setRoom] = useState(false);
  useLayoutEffect(() => {
    const element = pane.current;
    if (!element) return;
    const measure = () => setRoom(element.clientWidth >= docColumnPxAtRoot(Number.parseFloat(getComputedStyle(document.documentElement).fontSize)) + LEAST_PX);
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    measure();
    return () => watch.disconnect();
  }, [pane]);
  return hasRoom;
}

/** The least height a map under a long comparison keeps, in rem. */
const LEAST_REM = 26;

/** How much of the scroller lies above the row a map stands in, so the map is as high as what is left and whole at first sight. */
function useHeightAbove(seat: RefObject<HTMLElement | null>): number {
  const [above, setAbove] = useState(0);
  useLayoutEffect(() => {
    const row = seat.current?.parentElement;
    const scroller = row?.closest<HTMLElement>('[data-pane-scroll]');
    if (!row || !scroller) return;
    const measure = () => setAbove(Math.round(row.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop));
    const watch = new ResizeObserver(measure);
    for (const each of [row, ...(row.parentElement?.children ?? [])]) watch.observe(each);
    measure();
    return () => watch.disconnect();
  }, [seat]);
  return above;
}

/** The concept in question where it stands on the map, drawn by the map itself; a press reads what was pressed. */
export function NearMap({ near, asked, read, onRead }: { near: NearConcepts; asked: string; read: string; onRead: (id: string) => void }) {
  const t = useTranslations('askedDocument');
  const { nodes, edges } = useMemo(() => buildOntologyMapGraph(near.nodes, near.edges), [near]);
  const nameOf = (id: string) => nodes.find((node) => node.id === id)?.label ?? '';
  const marked = useMemo(() => new Map(nodes.map(({ id }) => [id, id === asked ? 'stale' as const : 'current' as const])), [asked, nodes]);
  const { ready } = useBodyLabelFont(useMemo(() => mapLabelText(nodes), [nodes]));
  const seat = useRef<HTMLElement>(null);
  const above = useHeightAbove(seat);
  const focus = useMemo(() => ({ selectedSlug: read }), [read]);
  const fit = useMemo(() => ({ around: asked }), [asked]);
  return <figure ref={seat} data-testid="review-map" className="map-beside-text relative min-w-0 flex-1">
    <figcaption className="sr-only">{t('mapShows', { concept: nameOf(asked), count: nodes.length - 1 })}</figcaption>
    <div aria-hidden className="sticky" style={{ top: above / 2, height: `max(${LEAST_REM}rem, calc(100cqh - ${above}px))` }}>
      {ready ? <OntologyMap key={asked} isAside nodes={nodes} edges={edges} focus={focus} evidenceStates={marked} overviewFit={fit} fitViewToken={0} relayoutToken={0} onSelect={onRead} /> : null}
    </div>
  </figure>;
}
