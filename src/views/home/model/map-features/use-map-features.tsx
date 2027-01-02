import type { VaultDoc } from '@/entities/docs-vault';
import { resolveNodeDocument, type KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { FEATURES } from '@/features/listed';
import type { ChosenConcepts, MapAgent, MapFeatureAction, PanelQuestion, QuestionRun } from '@/shared/lib/features/map-seat';
import { focusMapCanvasWhenReady } from '@/shared/lib/map-canvas/focus-map-canvas';
import { armMapLayoutMorph } from '@/shared/lib/map-canvas/map-layout-morph-store';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { selectTopologyPathRouteState, type HomeRouteState } from '../route-state/url-state';
import { applyMapView } from '../route-state/use-map-view-sync';
import { FeaturePanel } from './FeaturePanel';

interface Options {
  docs: VaultDoc[];
  nodes: KnowledgeGraphNode[];
  selectedSlug: string | null;
  memberSlugs: ReadonlySet<string> | null;
  /** The saved set on the map, when there is one. */
  memberSetName?: string | null;
  vaultPath: string | null;
  vaultLoaded?: boolean;
  routeState: HomeRouteState;
  setRouteState: (updater: Partial<HomeRouteState> | ((current: HomeRouteState) => HomeRouteState)) => void;
  onOpen: () => void;
  onChooseScope?: () => void;
  /** The search that chooses a scope stands open; one left without a choice chooses nothing later. */
  scopeSearchOpen?: boolean;
  onWrite: (slug: string) => void;
  /** Opens the relation editor on the two concepts, by the map's own ids. */
  onAddRelation: (fromId: string, toId: string) => void;
  runtime?: { id: string; label: string } | null;
  /** The conversation works on something, or waits for the person. */
  busy?: boolean;
  /** The last question a panel asked in this folder, and the feature whose panel it was. */
  asked?: { feature: string | null; run: QuestionRun | null };
  onOpenChat: () => void;
  onAsk?: (feature: string, question: PanelQuestion) => void;
  /** Absent while nobody in the chat could answer. */
  onDraft?: NonNullable<MapAgent['draft']>;
  onClosed?: () => void;
}

interface Opening {
  feature: string;
  key: string;
  chosen: ChosenConcepts;
  kept: string | null;
}

const routeKey = (route: HomeRouteState) => JSON.stringify([route.selectedSlug, route.pathSourceSlug, route.pathTargetSlug]);
const kebab = (id: string) => id.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const ON_THE_MAP = FEATURES.flatMap(({ id, map }) => (map ? [{ id, map }] : []));

/** What the listed features have on the map: an action on what is chosen, and the one panel open at a time. */
export function useMapFeatures({
  docs, nodes, selectedSlug, memberSlugs, memberSetName = null, vaultPath, vaultLoaded = true, routeState, setRouteState,
  onOpen, onChooseScope, scopeSearchOpen = false, onWrite, onAddRelation, runtime, busy = false, asked, onOpenChat, onAsk, onDraft, onClosed,
}: Options) {
  const t = useTranslations();
  const idBySlug = useMemo(() => new Map(nodes.flatMap((node) => {
    const slug = resolveNodeDocument(node).ownSlug;
    return slug ? [[slug, node.id] as const] : [];
  })), [nodes]);
  const memberIdentities = useMemo(() => {
    if (!memberSlugs) return null;
    const identities = new Map<string, string>();
    for (const doc of docs) {
      if (typeof doc.frontmatter.uid !== 'string') continue;
      identities.set(doc.slug, doc.frontmatter.uid);
      const id = idBySlug.get(doc.slug);
      if (id) identities.set(id, doc.frontmatter.uid);
    }
    return [...new Set([...memberSlugs].map((slug) => identities.get(slug) ?? `unresolved:${slug}`))].sort();
  }, [docs, idBySlug, memberSlugs]);
  const scopeKey = JSON.stringify([routeState.constellationIntent, memberIdentities]);
  /** The documents of these concepts, named by document or by the map's own ids. */
  const chosenOf = useCallback((slugs: ReadonlySet<string>, setName: string | null): ChosenConcepts => ({
    documents: docs.filter((doc) => slugs.has(doc.slug) || slugs.has(idBySlug.get(doc.slug) ?? '')).map((doc) => doc.slug),
    setName,
  }), [docs, idBySlug]);
  const chosen = useMemo(
    () => (memberSlugs?.size ? chosenOf(memberSlugs, memberSetName) : chosenOf(new Set(selectedSlug ? [selectedSlug] : []), null)),
    [chosenOf, memberSetName, memberSlugs, selectedSlug],
  );
  const offered = useMemo(
    () => (chosen.documents.length === 0 ? [] : ON_THE_MAP.flatMap((part) => {
      const { action } = part.map;
      const lacks = action.offers(chosen, docs) ? null : (action.lacks?.(chosen, docs) ?? null);
      return lacks !== null || action.offers(chosen, docs) ? [{ ...part, lacks }] : [];
    })),
    [chosen, docs],
  );

  // An open panel is still open when the person comes back from the document it sent them to.
  const [kept, setKept] = useArrivalMemory<Opening | null>(vaultPath ? `map-panel-open:${vaultPath}` : null, null);
  /** The last opening of each feature, the one in front last. The others are closed and keep their notices. */
  const [openings, setOpenings] = useState<readonly Opening[]>(kept ? [kept] : []);
  const active = openings.at(-1) ?? null;
  const bring = (opening: Opening) => setOpenings((all) => [...all.filter(({ feature }) => feature !== opening.feature), opening]);
  const [open, setOpen] = useState(kept !== null);
  if (kept && kept.key !== active?.key) {
    bring(kept);
    setOpen(true);
  }
  const trigger = useRef<HTMLElement | null>(null);
  const currentVault = useLatestRef(vaultPath);
  const expectedFocus = useRef<string | null>(null);
  const close = useCallback(() => {
    setKept(null);
    setOpen(false);
    onClosed?.();
  }, [onClosed, setKept]);
  const begin = useCallback((next: Omit<Opening, 'key'>) => {
    const opening = { ...next, key: crypto.randomUUID() };
    bring(opening);
    setKept(opening);
    setOpen(true);
  }, [setKept]);
  /** Choosing other concepts for the panel that stands open: what it hands on, then the choice on its way to the map. */
  const choosing = useRef<{ kept: string | null; isChosen: boolean } | null>(null);
  const scopeChosen = useCallback((id: string) => {
    if (choosing.current && id !== selectedSlug) choosing.current = { ...choosing.current, isChosen: true };
  }, [selectedSlug]);
  useEffect(() => {
    if (!scopeSearchOpen) return;
    return () => { if (!choosing.current?.isChosen) choosing.current = null; };
  }, [scopeSearchOpen]);
  const prior = useRef<{ vault: string | null; scope: string; route: string } | null>(null);
  useLayoutEffect(() => {
    // Until the folder is read, what the map shows is still arriving: no choice of the person's.
    if (!vaultLoaded || docs.length === 0) return;
    const next = { vault: vaultPath, scope: scopeKey, route: routeKey(routeState) };
    const before = prior.current;
    prior.current = next;
    const expected = expectedFocus.current;
    expectedFocus.current = null;
    if (!before) return;
    if (before.vault === next.vault && before.scope === next.scope && (before.route === next.route || expected === next.route)) return;
    const again = choosing.current;
    choosing.current = null;
    const goesOn = open && again?.isChosen && before.vault === next.vault && selectedSlug;
    const other = goesOn ? chosenOf(new Set([selectedSlug]), null) : null;
    const part = ON_THE_MAP.find(({ id }) => id === active?.feature);
    if (!other || !part?.map.action.offers(other, docs)) {
      close();
      return;
    }
    // The person chose this for the panel: it goes on here, over what it handed on.
    onClosed?.();
    begin({ feature: part.id, chosen: other, kept: again!.kept });
  }, [active, begin, chosenOf, close, docs, onClosed, open, routeState, scopeKey, selectedSlug, vaultLoaded, vaultPath]);
  const launch = useCallback((feature: string) => {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    choosing.current = null;
    if (open && active?.feature !== feature) onClosed?.();
    begin({ feature, chosen, kept: null });
    onOpen();
  }, [active, begin, chosen, onClosed, onOpen, open]);
  const show = useCallback((documents: readonly string[]) => {
    const [first, last] = [documents[0], documents.at(-1)];
    if (first === undefined || last === undefined) return;
    armMapLayoutMorph();
    applyMapView(null);
    const idOf = (slug: string) => idBySlug.get(slug) ?? slug;
    setRouteState((current) => {
      const flat = { ...current, mapView: null };
      const next = documents.length > 1
        ? selectTopologyPathRouteState(flat, { sourceSlug: idOf(first), targetSlug: idOf(last) })
        : { ...flat, selectedSlug: idOf(first), analysisMode: 'overview' as const, pathSourceSlug: null, pathTargetSlug: null };
      expectedFocus.current = routeKey(next);
      return next;
    });
  }, [idBySlug, setRouteState]);

  const actions = useMemo<readonly MapFeatureAction[]>(
    () => offered.map(({ id, lacks, map: { action } }) => ({ id, testId: kebab(id), label: t(action.labelKey), lacks: lacks && t(lacks), icons: action.icons, onOpen: () => { if (lacks === null) launch(id); } })),
    [launch, offered, t],
  );

  const isOpenNow = useLatestRef(open);
  const agentOf = (feature: string): MapAgent => {
    const run = asked?.feature === feature ? asked.run : null;
    const ask = runtime && onAsk ? (question: PanelQuestion) => {
      if (!vaultPath || busy) return;
      // Sent, a question no longer needs the panel or what the map shows: only its folder and what it rests on.
      const inFolder = () => currentVault.current === vaultPath;
      onAsk(feature, { ...question, stands: async () => inFolder() && await question.stands() && inFolder() });
    } : null;
    return { label: runtime?.label ?? null, busy: busy && run?.state !== 'running', run, openChat: onOpenChat, ask, draft: onDraft ?? null };
  };
  const panels = openings.flatMap((opening) => {
    const part = ON_THE_MAP.find(({ id }) => id === opening.feature);
    if (!part) return [];
    const isInFront = opening === active;
    return [
      <FeaturePanel
        key={opening.feature}
        id={opening.feature}
        load={part.map.panel}
        open={open && isInFront}
        opening={opening}
        map={{
          concepts: nodes,
          agent: agentOf(opening.feature),
          close: () => { if (isInFront) close(); },
          // What failed has nothing to come back to: the concept's own panel stands there instead.
          standsOnReturn: (stands) => { if (isInFront) setKept(stands ? opening : null); },
          show,
          chooseAnother: (handedOn) => { choosing.current = { kept: handedOn, isChosen: false }; onChooseScope?.(); },
          relate: (from, to) => {
            const ids = [idBySlug.get(from), idBySlug.get(to)] as const;
            if (!ids[0] || !ids[1]) return;
            close();
            onAddRelation(ids[0], ids[1]);
          },
          write: onWrite,
        }}
        onExited={() => {
          // Another feature's panel took its place, and the focus with it.
          if (isOpenNow.current) return;
          const entry = trigger.current?.isConnected ? trigger.current : document.querySelector<HTMLElement>('[data-testid="map-detail-panel-more-menu-trigger"]');
          if (entry) entry.focus();
          else focusMapCanvasWhenReady();
        }}
      />,
    ];
  });

  return {
    open,
    /** Hears a concept picked in the search, on its way to the map. */
    scopeChosen,
    actions,
    panel: panels.length > 0 ? <>{panels}</> : null,
  };
}
