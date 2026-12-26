import { resolveNodeDocument, type KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { VaultDoc } from '@/entities/docs-vault';
import { findingKey, forgetGrayArea, GrayAreaInspector, useInvestigationHistory, type GrayAreaCandidate, type GrayAreaRun, type GrayAreaSelection } from '@/features/gray-area';
import type { RecordedAnalysis } from '@/shared/contract/vault';
import type { InvestigationSendGuard } from '@/features/acp-session';
import { withRequestLine } from '@/shared/lib/agent-request/request-line';
import { useReviewMark } from '@/entities/vault-session';
import { oneLine } from '@/shared/lib/agent-request/data-block';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { focusMapCanvasWhenReady } from '@/shared/lib/map-canvas/focus-map-canvas';
import { armMapLayoutMorph } from '@/shared/lib/map-canvas/map-layout-morph-store';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { checkGrayAreaEvidence, type GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { useLocale, useTranslations } from 'use-intl';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { selectTopologyPathRouteState, type HomeRouteState } from '../route-state/url-state';
import { applyMapView } from '../route-state/use-map-view-sync';
import { ConnectCheckedCode } from './connect-checked-code';

interface Basis { snapshot: GrayAreaSnapshot; projectUid: string; sourceRoot: string }

interface Options {
  docs: VaultDoc[];
  nodes: KnowledgeGraphNode[];
  selectedSlug: string | null;
  memberSlugs: ReadonlySet<string> | null;
  /** The saved set on the map, when there is one. */
  memberSetName?: string | null;
  vaultPath: string | null;
  vaultHandle?: FileSystemDirectoryHandle | null;
  vaultLoaded?: boolean;
  routeState: HomeRouteState;
  setRouteState: (updater: Partial<HomeRouteState> | ((current: HomeRouteState) => HomeRouteState)) => void;
  onOpen: () => void;
  onChooseScope?: () => void;
  /** The search that chooses a scope stands open; one left without a choice chooses nothing later. */
  scopeSearchOpen?: boolean;
  onEdit: (slug: string) => void;
  /** Opens the relation editor on the two concepts, by the map's own ids. */
  onAddRelation?: (fromId: string, toId: string) => void;
  runtime?: { id: string; label: string } | null;
  /** The conversation works on something, or waits for the person. */
  busy?: boolean;
  run: GrayAreaRun | null;
  onOpenChat: () => void;
  onAnalyze?: (ask: Basis & { text: string; guard: InvestigationSendGuard; label: string; shown: string; finding: string; answer?: RecordedAnalysis }) => void;
  /** `subject` names what it is about. Absent while nobody in the chat could answer. */
  onPrepare?: (text: string, subject: string, basis: Basis | undefined) => void;
  onClosed?: () => void;
}

const routeKey = (route: HomeRouteState) => JSON.stringify([route.selectedSlug, route.pathSourceSlug, route.pathTargetSlug]);

/** The check of what the ontology misses, for the concepts chosen on the map. */
export function useTopologyGrayArea({
  docs, nodes, selectedSlug, memberSlugs, memberSetName = null, vaultPath, vaultHandle, vaultLoaded = true, routeState, setRouteState,
  onOpen, onChooseScope, scopeSearchOpen = false, onEdit, onAddRelation, runtime, busy = false, run, onOpenChat, onAnalyze, onPrepare, onClosed,
}: Options) {
  const t = useTranslations('grayArea');
  const locale = useLocale();
  const review = useReviewMark();
  // A review being taken back counts no more from the press on: its row returns before the file does.
  const reviews = useMemo(
    () => Object.fromEntries(Object.entries(review.marks).filter(([slug]) => !review.undoing.has(slug))),
    [review.marks, review.undoing],
  );
  const nameOf = useCallback((slug: string) => {
    const doc = docs.find((item) => item.slug === slug);
    return doc ? resolveLocaleDisplayName(doc.frontmatter, locale, doc.title) : slug;
  }, [docs, locale]);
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
  const revision = docs.map((doc) => `${doc.slug}:${doc.mtime ?? doc.updatedAt}`).join('|');
  /** The check of these concepts, by document or by the map's own ids; `setName` names a saved set. */
  const checkOf = useCallback((slugs: ReadonlySet<string>, setName: string | null): Omit<GrayAreaSelection, 'key'> | null => {
    const projects = docs.filter((doc) => doc.frontmatter.kind === 'project');
    const matches = docs.filter((doc) => (slugs.has(doc.slug) || slugs.has(idBySlug.get(doc.slug) ?? '')) && typeof doc.frontmatter.uid === 'string');
    if (!matches.length) return null;
    const domains = new Set(matches.map((doc) => (doc.frontmatter.kind === 'domain' ? doc.slug : doc.frontmatter.domain)).filter((slug): slug is string => typeof slug === 'string'));
    const eligible = projects.filter((project) => matches.some((doc) => doc.slug === project.slug)
      || (Array.isArray(project.frontmatter.domains) ? project.frontmatter.domains : []).some((slug) => domains.has(String(slug))));
    const project = eligible.length === 1 ? eligible[0] : projects.length === 1 ? projects[0] : null;
    if (!project) return null;
    const names = matches.map((doc) => nameOf(doc.slug));
    return {
      projectSlug: project.slug,
      projectUid: typeof project.frontmatter.uid === 'string' ? project.frontmatter.uid : undefined,
      projectName: nameOf(project.slug),
      uids: matches.map((doc) => String(doc.frontmatter.uid)).sort(),
      names,
      label: setName ?? (names.length === 1 ? names[0]! : null),
    };
  }, [docs, idBySlug, nameOf]);
  const selected = useMemo(
    () => memberSlugs?.size ? checkOf(memberSlugs, memberSetName) : checkOf(new Set(selectedSlug ? [selectedSlug] : []), null),
    [checkOf, memberSetName, memberSlugs, selectedSlug],
  );

  // An open panel is still open when the person comes back from the document it sent them to.
  const [kept, setKept] = useArrivalMemory<GrayAreaSelection | null>(vaultPath ? `gray-area-open:${vaultPath}` : null, null);
  const [active, setActive] = useState<GrayAreaSelection | null>(kept);
  const [open, setOpen] = useState(kept !== null);
  if (kept && kept.key !== active?.key) {
    setActive(kept);
    setOpen(true);
  }
  const trigger = useRef<HTMLElement | null>(null);
  const currentVault = useLatestRef(vaultPath);
  const expectedFocus = useRef<string | null>(null);
  const close = useCallback(() => {
    if (active) forgetGrayArea(active);
    setKept(null);
    setOpen(false);
    onClosed?.();
  }, [active, onClosed, setKept]);
  const begin = useCallback((selection: Omit<GrayAreaSelection, 'key'>) => {
    const opening = { ...selection, key: crypto.randomUUID() };
    setActive(opening);
    setKept(opening);
    setOpen(true);
  }, [setKept]);
  /** Choosing another scope for the check that stands open: the folder agreed to, then the choice on its way to the map. */
  const choosing = useRef<{ agreed: string | null; isChosen: boolean } | null>(null);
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
    const asked = expectedFocus.current;
    expectedFocus.current = null;
    if (!before) return;
    if (before.vault === next.vault && before.scope === next.scope && (before.route === next.route || asked === next.route)) return;
    const again = choosing.current;
    choosing.current = null;
    const chosen = open && again?.isChosen && before.vault === next.vault && selectedSlug ? checkOf(new Set([selectedSlug]), null) : null;
    if (!chosen) {
      close();
      return;
    }
    // The person chose this for the check: it goes on here, over the folder they already let it read.
    if (active) forgetGrayArea(active);
    onClosed?.();
    begin({ ...chosen, agreed: again!.agreed });
  }, [active, begin, checkOf, close, docs.length, onClosed, open, routeState, scopeKey, selectedSlug, vaultLoaded, vaultPath]);
  const launch = useCallback(() => {
    if (!selected) return;
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    choosing.current = null;
    begin(selected);
    onOpen();
  }, [begin, onOpen, selected]);
  const focus = useCallback((candidate: GrayAreaCandidate) => {
    armMapLayoutMorph();
    applyMapView(null);
    const idOf = (slug: string) => idBySlug.get(slug) ?? slug;
    setRouteState((current) => {
      const path = candidate.kind === 'missing-link' && candidate.relatedSlug ? [candidate.slug, candidate.relatedSlug] : candidate.path;
      const flat = { ...current, mapView: null };
      const next = path.length > 1
        ? selectTopologyPathRouteState(flat, { sourceSlug: idOf(path[0]!), targetSlug: idOf(path.at(-1)!) })
        : { ...flat, selectedSlug: idOf(path[0] ?? candidate.slug), analysisMode: 'overview' as const, pathSourceSlug: null, pathTargetSlug: null };
      expectedFocus.current = routeKey(next);
      return next;
    });
  }, [idBySlug, setRouteState]);
  const history = useInvestigationHistory(vaultLoaded ? vaultHandle : null);

  const subjectOf = (candidate: GrayAreaCandidate) => [candidate.slug, candidate.relatedSlug].filter((slug): slug is string => Boolean(slug)).map(nameOf).join(' · ');
  const basisOf = (snapshot: GrayAreaSnapshot, sourceRoot: string): Basis | undefined =>
    active?.projectUid ? { snapshot, projectUid: active.projectUid, sourceRoot } : undefined;
  /** The request in a person's words, which is all the conversation shows of it. */
  const lineOf = (candidate: GrayAreaCandidate, asksFix: boolean) => {
    const subject = oneLine(subjectOf(candidate));
    return asksFix ? t('fixLine', { subject }) : t('askLine', { subject, kind: candidate.kind === 'missing-link' ? 'link' : candidate.kind === 'recorded-gap' ? 'gap' : 'code' });
  };
  const ask = runtime && onAnalyze && active?.projectUid ? (text: string, candidate: GrayAreaCandidate, snapshot: GrayAreaSnapshot, sourceRoot: string, answer?: RecordedAnalysis) => {
    if (!vaultPath || busy) return;
    // Sent, the question no longer needs the panel or what the map shows: only its folder and its evidence.
    const stands = () => currentVault.current === vaultPath;
    const guard: InvestigationSendGuard = {
      runtimeId: runtime.id,
      revalidate: async () => stands() && await checkGrayAreaEvidence(vaultPath, snapshot) && stands(),
    };
    onAnalyze({ text, snapshot, projectUid: active.projectUid!, sourceRoot, guard, label: subjectOf(candidate), shown: lineOf(candidate, answer !== undefined), finding: findingKey(candidate), answer });
  } : undefined;

  return {
    open,
    /** Hears a concept picked in the search, on its way to the map. */
    scopeChosen,
    action: selected ? { label: t('entry'), onOpen: launch } : undefined,
    inspector: active ? (
      <GrayAreaInspector
        open={open} vaultPath={vaultPath} selection={active} revision={revision}
        reviews={reviews} reviewing={review.busy} history={history}
        agent={{ label: runtime?.label ?? null, busy: busy && run?.state !== 'running', run, onOpenChat }}
        nameOf={nameOf}
        onClose={close}
        onFocus={focus}
        onNarrowScope={(agreed) => { choosing.current = { agreed, isChosen: false }; onChooseScope?.(); }}
        // A failure has nothing to come back to: the concept's own panel stands there instead.
        onStands={(stands) => setKept(stands ? active : null)}
        connectCode={vaultHandle ? ({ isChecking, onConnected }) => (
          <ConnectCheckedCode vaultHandle={vaultHandle} projectSlug={active.projectSlug} docs={docs} nodes={nodes} isChecking={isChecking} onConnected={onConnected} />
        ) : undefined}
        onEdit={onEdit}
        onStillRight={(slug, name) => {
          // The files were read again since the press; another folder may have been opened meanwhile.
          if (currentVault.current !== vaultPath) return;
          const doc = docs.find((item) => item.slug === slug);
          if (doc) void review.confirm(doc, { waited: doc.frontmatter.review_state === 'needs_review', name });
        }}
        onAddRelation={onAddRelation ? ({ slug, relatedSlug }) => {
          const from = idBySlug.get(slug);
          const to = relatedSlug ? idBySlug.get(relatedSlug) : undefined;
          if (!from || !to) return;
          close();
          onAddRelation(from, to);
        } : undefined}
        onAnalyze={ask}
        asSent={runtime ? (text, candidate, asksFix) => withRequestLine(text, lineOf(candidate, asksFix)) : undefined}
        onPrepare={onPrepare ? (packet, candidate, snapshot, sourceRoot, answer) => {
          const subject = subjectOf(candidate);
          const question = t(candidate.kind === 'missing-link' ? 'readImport' : candidate.kind === 'changed-source' ? 'readDrift' : 'readGap');
          const lead = answer ? lineOf(candidate, true) : t('draftLead', { subject: oneLine(subject), question });
          onPrepare(`${lead}\n\nScope:\n\n${packet}`, subject, basisOf(snapshot, sourceRoot));
        } : undefined}
        onExited={() => {
          const entry = trigger.current?.isConnected ? trigger.current : document.querySelector<HTMLElement>('[data-testid="map-detail-panel-more-menu-trigger"]');
          if (entry) entry.focus();
          else focusMapCanvasWhenReady();
        }}
      />
    ) : null,
  };
}
