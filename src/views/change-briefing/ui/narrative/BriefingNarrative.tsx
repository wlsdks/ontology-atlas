import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale, useTranslations } from 'use-intl';
import { ChevronRight, FileText, Settings2, Sparkles } from 'lucide-react';
import { Link } from '@/shared/ui/routing/link';
import { Button, Chip, Dialog, RowButton, Select } from '@/shared/ui';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { controlClass } from '@/shared/ui/control-class';
import { gitBriefingPullDescriptions, gitBriefingRepositories, gitBriefingSavedPullDescriptions, type SavedPulls, type ChangeBriefing, type PullDescriptions, type PullLookupFailure } from '@/shared/lib/git/tauri-change-briefing';
import { isLocalEndpointReady, readLocalEndpoint, subscribeLocalEndpointChange } from '@/shared/lib/llm-connection/local-endpoint';
import { formatPrTime, prCopyDetails } from '../../model/pr-copy';
import { authorEvidence, type AuthorEvidenceKind } from '../../model/author-evidence';
import { narrativeSources, sourcePassages, type NarrativeClaim, type NarrativeSource } from '../../model/narrative';
import { usePeriodNarrative } from '../../model/use-period-narrative';
import { PeriodPlanDialog } from './PeriodPlanDialog';
import { OriginalSourceBody } from '../sources/OriginalSourceBody';
import { PeriodRunStatus, PeriodRunDetails } from './PeriodRunStatus';

export type BriefingReadingMode = 'summary' | 'sources' | 'code';

export function BriefingNarrative({ data, period, onReadCode, clearedAt, mode, onMode, repository, setRepository, coverageSeat, commitOnly = false, onActivity }: {
  data: ChangeBriefing; period: string; onReadCode: () => void; clearedAt: number;
  mode: BriefingReadingMode; onMode: (mode: BriefingReadingMode) => void;
  repository: string; setRepository: (next: string) => void;
  coverageSeat: HTMLElement | null;
  commitOnly?: boolean;
  onActivity?: (activity: { busy: string; stop: () => void } | null) => void;
}) {
  const t = useTranslations('gitBriefing');
  const review = useTranslations('prBriefing');
  const locale = useLocale();
  const [local, setLocal] = useState(readLocalEndpoint);
  useEffect(() => subscribeLocalEndpointChange(() => setLocal(readLocalEndpoint())), []);
  const memory = JSON.stringify(['source-narrative', data.sourceRoot, data.snapshot, period, ...(commitOnly ? ['commit-only'] : [])]);
  const [repositories, setRepositories] = useState<string[] | null>(null);
  const [pulls, setPulls] = useArrivalMemory<PullDescriptions | null>(`${memory}:pulls`, null);
  const [savedEntry, setSavedEntry] = useState<{ repository: string; snapshot: string; value: SavedPulls | null } | null>(null);
  const saved = !commitOnly && savedEntry?.repository === repository && savedEntry.snapshot === data.snapshot ? savedEntry.value : null;
  const prRevision = useRef(0);
  const clearRef = useRef(clearedAt);
  useEffect(() => { clearRef.current = clearedAt; prRevision.current++; }, [clearedAt]);
  useEffect(() => {
    if (commitOnly || !repository || pulls?.repository === repository) return;
    let alive = true;
    const revision = prRevision.current;
    void gitBriefingSavedPullDescriptions(data, repository).then(value => {
      if (!alive || revision !== prRevision.current) return;
      setSavedEntry({ repository, snapshot: data.snapshot, value });
      if (value?.pulls?.descriptions.length) setPulls(value.pulls);
    }, () => { if (alive && revision === prRevision.current) setSavedEntry({ repository, snapshot: data.snapshot, value: { status: 'unavailable', pulls: null, omitted: 0, ignored: 0 } }); });
    return () => { alive = false; };
  }, [commitOnly, data, repository, pulls, setPulls, clearedAt]);
  const [prLoading, setPrLoading] = useState(false);
  const [prError, setPrError] = useState(false);
  const [prStopped, setPrStopped] = useState(false);
  const [prFailure, setPrFailure] = useArrivalMemory<PullLookupFailure | null>(commitOnly ? null : 'git-pr:github-rate-limit', null);
  const [retryNow, setRetryNow] = useState(() => Date.now());
  const prCooldown = Date.parse(prFailure?.retryAt ?? '') > retryNow;
  useEffect(() => {
    const delay = Date.parse(prFailure?.retryAt ?? '') - Date.now();
    if (!Number.isFinite(delay)) return;
    const timer = window.setTimeout(() => setRetryNow(Date.now()), Math.max(0, delay));
    return () => window.clearTimeout(timer);
  }, [prFailure]);
  const prController = useRef<AbortController | null>(null);
  useEffect(() => () => prController.current?.abort(), []);
  const resultRef = useRef<HTMLHeadingElement>(null);
  const sourceRef = useRef<HTMLElement>(null);
  const citationRef = useRef<HTMLButtonElement | null>(null);
  const [reader, setReader] = useArrivalMemory<{ id: string; source: NarrativeSource; passage: string | null; head: string; fromList: boolean; returnScroll: number; originIndex: number; reportIdentity: string | null } | null>(`${memory}:reader`, null);
  const [pinnedOverviewSource, setPinnedOverviewSource] = useState<string | null>(null);
  const [visibleSources, setVisibleSources] = useArrivalMemory(`${memory}:source-rows`, 40);
  useLayoutEffect(() => {
    const section = sourceRef.current;
    const main = section?.closest('main');
    if (!reader || mode !== 'sources' || !section || !main) return;
    const positionKey = JSON.stringify([memory, reader.source.id, reader.source.version, reader.passage, 'reader-position']);
    const position = readArrivalMemory<number>(positionKey);
    if (position !== undefined) {
      main.scrollTop = position;
    }
    section.focus({ preventScroll: true });
    const remember = () => {
      if (!section.closest('[hidden]')) writeArrivalMemory(positionKey, main.scrollTop);
    };
    main.addEventListener('scroll', remember, { passive: true });
    return () => main.removeEventListener('scroll', remember);
  }, [memory, mode, reader]);
  const [scopeOpen, setScopeOpen] = useState(false);
  const scopeId = useId();
  const scopeOpener = useRef<HTMLButtonElement | null>(null);
  const originalsHeading = useRef<HTMLHeadingElement>(null);
  const originalsList = useRef<HTMLDivElement>(null);
  const matchedPulls = !commitOnly && pulls?.repository === repository ? pulls : null;
  const hasPrDescriptions = Boolean(matchedPulls?.descriptions.length);
  const hasSavedCopies = Boolean(matchedPulls?.descriptions.some(pr => pr.copyKind === 'saved' && !(clearedAt && Date.parse(pr.fetchedAt) <= clearedAt)));
  const preferPrRead = Boolean(repository || repositories?.length) && !matchedPulls && !prError && !prStopped && !prFailure;
  const sources = useMemo(() => narrativeSources(data, matchedPulls?.descriptions ?? []), [data, matchedPulls]);
  const key = JSON.stringify([data.sourceRoot, data.snapshot, data.head, data.base, data.tip, period, matchedPulls && [matchedPulls.repository, matchedPulls.status, matchedPulls.unchecked, matchedPulls.uncheckedCommits, matchedPulls.unlinked, matchedPulls.descriptions.map(pr => [pr.digest, pr.updatedAt, pr.fetchedAt])], local.baseUrl, local.model, locale]);
  const api = usePeriodNarrative({ data, period, sources, lookup: { status: matchedPulls?.status ?? 'not-requested', unchecked: commitOnly ? 0 : matchedPulls?.unchecked ?? data.commits.length, unlinked: matchedPulls?.unlinked ?? 0 }, identity: commitOnly ? JSON.stringify([key, 'commit-only']) : key, connection: local, locale, commitOnly });
  const { current, busy: activeBusy, failure, prepare } = api;
  const stopRef = useRef(api.stop);
  useEffect(() => { stopRef.current = api.stop; }, [api.stop]);
  useEffect(() => {
    onActivity?.(activeBusy ? { busy: activeBusy, stop: () => stopRef.current() } : null);
    return () => onActivity?.(null);
  }, [activeBusy, onActivity]);
  const error = failure?.code;
  const reportIdentity = api.run && current ? `${api.run.id}:${current.index}` : null;
  const displaySources = sources;
  const firstSources = displaySources.slice(0, 5);
  const pinnedSource = pinnedOverviewSource && displaySources.find(source => source.id === pinnedOverviewSource);
  const recentSources = pinnedSource && !firstSources.some(source => source.id === pinnedSource.id)
    ? [...firstSources.slice(0, 4), pinnedSource]
    : firstSources;
  useEffect(() => {
    if (!current?.overview) return;
    requestAnimationFrame(() => {
      const modalOpen = Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]'))
        .some(dialog => getComputedStyle(dialog).pointerEvents !== 'none');
      if (modalOpen) return;
      if (sourceRef.current && !sourceRef.current.closest('[hidden]')) return;
      if (resultRef.current?.closest('[hidden]')) return;
      resultRef.current?.focus();
      resultRef.current?.scrollIntoView({ block: 'start' });
    });
  }, [current?.overview]);
  useEffect(() => {
    if (commitOnly) return;
    let alive = true;
    void gitBriefingRepositories(data).then(values => { if (alive) { setRepositories(values); if (!values.includes(repository)) setRepository(values.length === 1 ? values[0] : ''); } }, () => { if (alive) setRepositories([]); });
    return () => { alive = false; };
  }, [commitOnly, data, repository, setRepository]);
  async function readPrs() {
    if (!repository || prLoading) return;
    prRevision.current++;
    const clearBefore = clearRef.current;
    const owned = new AbortController(); prController.current = owned;
    setPrLoading(true); setPrError(false); setPrStopped(false); setPrFailure(null);
    try {
      const value = await gitBriefingPullDescriptions(data, repository, owned.signal, hasPrDescriptions);
      if (!value) throw new Error();
      setPrFailure(value.failure?.kind === 'rate-limited' ? value.failure : null);
      if (clearBefore !== clearRef.current) { value.descriptions = value.descriptions.map(pr => ({ ...pr, copyKind: 'session' })); value.saved = { status: 'unchanged', saved: 0, unsaved: 0, evicted: 0 }; }
      if ((value.status === 'unavailable' || value.failure) && hasPrDescriptions) setPrError(true);
      else { setPulls(value); setSavedEntry(null); }
    }
    catch { if (owned.signal.aborted) setPrStopped(true); else setPrError(true); }
    finally { setPrLoading(false); }
  }
  function openScope(button: HTMLButtonElement) {
    button.focus({ preventScroll: true });
    scopeOpener.current = button; setScopeOpen(true);
  }
  function closeScope() {
    setScopeOpen(false);
    requestAnimationFrame(() => {
      if (scopeOpener.current?.isConnected) return;
      const target = sourceRef.current ?? resultRef.current;
      if (!target?.closest('[hidden]')) target?.focus({ preventScroll: true });
    });
  }
  function closeReader() {
    const fromList = reader?.fromList;
    const sameReport = Boolean(fromList || (reader && reader.reportIdentity === reportIdentity));
    const main = sourceRef.current?.closest('main');
    const returnScroll = reader?.returnScroll;
    if (reader && !fromList && reader.reportIdentity === null) setPinnedOverviewSource(reader.source.id);
    setReader(null);
    onMode(fromList ? 'sources' : 'summary');
    requestAnimationFrame(() => {
      const rememberedOrigin = reader && main?.querySelectorAll<HTMLElement>(`[data-briefing-origin="${CSS.escape(reader.passage ?? reader.source.id)}"]`)[reader.originIndex];
      const origin = citationRef.current?.isConnected ? citationRef.current : rememberedOrigin;
      if (sameReport && main?.isConnected && returnScroll !== undefined) main.scrollTop = returnScroll;
      if (sameReport && origin?.isConnected && !origin.closest('[inert],[hidden]')) origin.focus({ preventScroll: true });
      else {
        const target = fromList ? originalsHeading.current : resultRef.current;
        target?.focus({ preventScroll: sameReport });
        if (!sameReport) target?.scrollIntoView({ block: 'start' });
      }
    });
  }
  function showSourceList() {
    setReader(null); onMode('sources');
    requestAnimationFrame(() => { originalsHeading.current?.focus(); originalsHeading.current?.scrollIntoView({ block: 'start' }); });
  }
  function readCitation(passageId: string, button: HTMLButtonElement) {
    const source = current?.packet.sources.find(source => sourcePassages(source).some(passage => passage.id === passageId));
    if (!source) return;
    openSource(source, passageId, button);
  }
  function openSource(source: NarrativeSource, passage: string | null, button: HTMLButtonElement, fromList = false) {
    if (current && !current.overview) api.select(current.index);
    citationRef.current = button;
    const main = button.closest('main');
    const originIndex = Array.from(main?.querySelectorAll(`[data-briefing-origin="${CSS.escape(passage ?? source.id)}"]`) ?? []).indexOf(button);
    onMode('sources');
    setReader({ id: crypto.randomUUID(), source, passage, fromList, reportIdentity, returnScroll: main?.scrollTop ?? 0, originIndex, head: api.run?.plan.sources.some(value => value.id === source.id && value.version === source.version) ? api.run.head : data.head });
    requestAnimationFrame(() => {
      const section = sourceRef.current;
      if (section && document.activeElement !== section && section.contains(document.activeElement)) return;
      section?.focus({ preventScroll: true });
      const target = passage ? section?.querySelector(`[data-source-passage~="${CSS.escape(passage)}"]`) : null;
      (target ?? section)?.scrollIntoView({ block: 'start' });
    });
  }
  const copyLabel = (source: NarrativeSource) => { const copy = prCopyDetails(source, clearedAt, locale); return t(copy.key, { fetchedAt: copy.fetchedAt }); };
  const citations = new Map((current?.packet.sources ?? []).flatMap(source => sourcePassages(source).map(passage => ({ source, passage }))).map((value, index) => [value.passage.id, { source: value.source, passage: value.passage, number: index + 1 }]));
  function claim(value: NarrativeClaim) {
    return <div className="flex flex-wrap items-center gap-x-3 gap-y-2"><p className="max-w-prose whitespace-pre-wrap break-words text-body-lg">{value.text}</p><div className="flex flex-wrap items-center gap-2">{value.inferred && <span className="text-label text-[color:var(--color-text-secondary)]">{t('inferred')}</span>}{value.evidence.map((id, index) => <Chip key={id} data-briefing-origin={id} size="lg" tone="muted" aria-label={t('sourceCitation', { source: citations.get(id)?.source.title ?? '' })} onClick={event => readCitation(id, event.currentTarget)}><FileText size={14} aria-hidden />{t('sourceNumber', { number: citations.get(id)?.number ?? index + 1 })}</Chip>)}</div></div>;
  }
  function authorRecord(value: NarrativeClaim, kind: AuthorEvidenceKind) {
    return <div className="space-y-3">{value.evidence.map((id, index) => {
      const cited = citations.get(id);
      if (!cited) return null;
      const excerpt = authorEvidence(sourcePassages(cited.source), kind).find(value => value.id === id);
      if (!excerpt) return null;
      return <div key={id} className="space-y-2">{kind === 'limits' && <blockquote data-testid="briefing-limit-source" className="whitespace-normal break-words border-l border-[color:var(--color-border-soft)] pl-3 text-body-lg text-[color:var(--color-text-secondary)]">{excerpt.text}</blockquote>}<Chip data-briefing-origin={id} size="lg" tone="muted" aria-label={t('sourceCitation', { source: cited.source.title })} onClick={event => readCitation(id, event.currentTarget)}><FileText size={14} aria-hidden />{t('sourceNumber', { number: citations.get(id)?.number ?? index + 1 })}</Chip></div>;
    })}</div>;
  }
  const modelReady = isLocalEndpointReady(local);
  const prAction = !commitOnly && (repository || Boolean(repositories?.length)) && <Button className="atlas-touch-floor atlas-touch-floor-wide" variant="outline" size="sm" aria-describedby={prFailure ? 'git-pr-rate-limit' : undefined} disabled={!repository || prLoading || prCooldown || Boolean(activeBusy)} onClick={() => { void readPrs(); }}><FileText size={16} aria-hidden />{t(prLoading ? 'prLoading' : hasPrDescriptions ? 'prRefresh' : 'readPrs')}</Button>;
  const modelAction = modelReady
    ? <Button className="atlas-touch-floor atlas-touch-floor-wide" variant="outline" size="sm" aria-describedby={!current && !hasPrDescriptions ? 'git-briefing-commit-only-note' : undefined} disabled={Boolean(activeBusy) || prLoading} onClick={event => { void prepare(event.currentTarget); }}><Sparkles size={16} aria-hidden />{t(current ? 'rebuildSummary' : hasPrDescriptions ? 'analyse' : 'analyseCommits')}</Button>
    : <Link to="/$locale/agents/" search={{ tab: 'models', returnTo: 'changes' }} className={controlClass({ shape: 'chip', size: 'lg', tone: 'secondary', hoverSurface: 'lift', hoverInk: 'strong', className: 'atlas-touch-floor atlas-touch-floor-wide' })}><Settings2 size={16} aria-hidden />{t('chooseModel')}</Link>;
  const actions = (forView: 'summary' | 'sources') => <div className="space-y-3">
    {!commitOnly && repositories && repositories.length > 1 && <Select ariaLabel={t('remoteSelection')} value={repository} onChange={setRepository} placeholder={t('remoteSelection')} options={repositories.map(value => ({ value, label: value }))} />}
    <div className="flex flex-wrap items-center gap-3">
      {forView === 'sources' ? prAction : preferPrRead ? <>{prAction}{modelAction}</> : <>{modelAction}{!current && prAction}</>}
    </div>
    {!current && !hasPrDescriptions && forView === 'summary' && <p id="git-briefing-commit-only-note" className="max-w-prose text-label text-[color:var(--color-text-secondary)]">{t('commitOnlyNote')}</p>}
  </div>;
  const prMessages = <div className="space-y-3">
    {repositories?.length === 0 && <p className="text-body text-[color:var(--color-text-secondary)]">{t('prUnsupported')}</p>}
      {matchedPulls && hasSavedCopies && <div role="status" className="max-w-prose space-y-1 text-body text-[color:var(--color-text-secondary)]"><p>{t('prSavedReady', { count: matchedPulls.descriptions.length })}</p><p>{t('prSavedUnchecked', { count: matchedPulls.unchecked })}</p></div>}
      {!saved && !matchedPulls && repository && !prLoading && !prError && !prStopped && <p role="status" className="text-body text-[color:var(--color-text-secondary)]">{t('prSavedLoading')}</p>}
      {saved && <div role="status" className="max-w-prose space-y-1 text-body text-[color:var(--color-text-secondary)]">
        {saved.status !== 'ready' ? <p>{t(saved.status === 'unsupported' ? 'prSavedUnsupported' : 'prSavedUnavailable')}</p> : !saved.pulls?.descriptions.length && <p>{t('prSavedNone')}</p>}
        {saved.omitted > 0 && <p>{t('prSavedOmitted', { count: saved.omitted })}</p>}{saved.ignored > 0 && <p>{t('prSavedIgnored', { count: saved.ignored })}</p>}
      </div>}
      {matchedPulls?.saved && !matchedPulls.descriptions.some(pr => clearedAt && Date.parse(pr.fetchedAt) <= clearedAt) && matchedPulls.saved.status !== 'unchanged' && <div role="status" className="max-w-prose space-y-1 text-body text-[color:var(--color-text-secondary)]">
        <p>{t(matchedPulls.saved.status === 'saved' ? 'prSavedUpdated' : matchedPulls.saved.status === 'unsupported' ? 'prSavedUnsupported' : matchedPulls.saved.status === 'superseded' ? 'prSaveSuperseded' : 'prSaveFailed', { count: matchedPulls.saved.saved })}</p>
        {matchedPulls.saved.unsaved > 0 && <p>{t('prSaveTooLarge', { count: matchedPulls.saved.unsaved })}</p>}{matchedPulls.saved.evicted > 0 && <p>{t('prSavedEvicted', { count: matchedPulls.saved.evicted })}</p>}
      </div>}
      {prStopped && <p role="status" className="text-body text-[color:var(--color-text-secondary)]">{t('prCancelled')}</p>}
      {(prError || matchedPulls?.status === 'unavailable') && (!prFailure || hasPrDescriptions) && <p role="status" className="text-body text-[color:var(--color-status-warning)]">{t(prError && hasPrDescriptions ? 'prRefreshFailed' : 'prUnavailable')}</p>}
      {!prLoading && prFailure && <div role="status" className="space-y-2 text-body text-[color:var(--color-status-warning)]"><p>{t('prRateLimited')}</p><p>{prFailure.retryAt && Number.isFinite(Date.parse(prFailure.retryAt)) ? t('prRetryAt', { time: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(prFailure.retryAt)) }) : t('prRetryUnknown')}</p></div>}
      {matchedPulls && matchedPulls.unlinked > 0 && <p role="status" className="text-body text-[color:var(--color-status-warning)]">{t('prUnlinked')}</p>}
      {!matchedPulls && !repository && !prLoading && !prError && !prStopped && !prFailure && <p className="text-body text-[color:var(--color-text-secondary)]">{t('prNotRequested')}</p>}
      {matchedPulls?.status === 'partial' && !hasSavedCopies && <p role="status" className="text-body text-[color:var(--color-status-warning)]">{t('prPartial')}</p>}
      {matchedPulls?.status === 'measured' && matchedPulls.descriptions.length === 0 && <p role="status" className="text-body text-[color:var(--color-text-secondary)]">{t('noPr')}</p>}
  </div>;
  const periodStatus = <>
    <PeriodRunStatus api={api} />
    {activeBusy && <div role="status" className="flex flex-wrap items-center gap-3"><p>{t(activeBusy === 'cancelling' ? 'periodStopping' : activeBusy === 'preparing' ? 'preparing' : api.run?.execution.status === 'overview' ? 'periodSynthesizing' : 'periodProgress', { current: Math.min((api.run?.execution.accepted.length ?? 0) + 1, api.run?.plan.parts.length ?? 0), parts: api.run?.plan.parts.length ?? 0, completed: api.run?.execution.accepted.length ?? 0 })}</p><Button className="atlas-touch-floor atlas-touch-floor-wide" variant="outline" size="sm" disabled={activeBusy === 'cancelling'} onClick={api.stop}>{t('stop')}</Button></div>}
  </>;
  return <section aria-label={t('title')} className="space-y-6" data-testid="briefing-narrative">
    {coverageSeat && createPortal(<Button className="atlas-touch-floor atlas-touch-floor-wide" variant="ghost" size="sm" data-testid="briefing-coverage" onClick={event => openScope(event.currentTarget)}>{t('scopeDetails')}</Button>, coverageSeat)}
    {reader && mode === 'sources' && api.run ? <div className="flex min-h-10 items-center">{periodStatus}</div> : periodStatus}
    {hasSavedCopies && <p className="text-label text-[color:var(--color-text-secondary)]">{t('savedPrStatus')}</p>}
    {(prError || matchedPulls?.status === 'unavailable') && <p role="status" className="max-w-prose text-body text-[color:var(--color-status-warning)]">{t(hasPrDescriptions ? 'prRefreshFailed' : 'prUnavailable')}</p>}
    {prFailure && <div id="git-pr-rate-limit" role="status" className="max-w-prose space-y-1 text-body text-[color:var(--color-status-warning)]"><p>{t('prRateLimited')}</p><p>{prFailure.retryAt && Number.isFinite(Date.parse(prFailure.retryAt)) ? t('prRetryAt', { time: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(prFailure.retryAt)) }) : t('prRetryUnknown')}</p></div>}
    {saved && saved.status !== 'ready' && <p role="status" className="max-w-prose text-body text-[color:var(--color-status-warning)]">{t(saved.status === 'unsupported' ? 'prSavedUnsupported' : 'prSavedUnavailable')}</p>}
    {matchedPulls?.saved && ['unavailable', 'unsupported', 'superseded'].includes(matchedPulls.saved.status) && <p role="status" className="max-w-prose text-body text-[color:var(--color-status-warning)]">{t(matchedPulls.saved.status === 'unsupported' ? 'prSavedUnsupported' : matchedPulls.saved.status === 'superseded' ? 'prSaveSuperseded' : 'prSaveFailed')}</p>}
    {matchedPulls && (matchedPulls.status === 'partial' || matchedPulls.unchecked > 0) && <p role="status" className="max-w-prose text-body text-[color:var(--color-status-warning)]">{t('prUnchecked')}</p>}
    {matchedPulls && matchedPulls.unlinked > 0 && <p role="status" className="max-w-prose text-body text-[color:var(--color-status-warning)]">{t('prUnlinked')}</p>}
    {prLoading && <div role="status" className="flex flex-wrap items-center gap-3"><p>{t('prLoading')}</p><Button className="atlas-touch-floor atlas-touch-floor-wide" variant="outline" size="sm" onClick={() => prController.current?.abort()}>{t('stop')}</Button></div>}
    {prStopped && <p role="status" className="max-w-prose text-body text-[color:var(--color-text-secondary)]">{t('prCancelled')}</p>}
    {saved && saved.omitted > 0 && <p role="status" className="max-w-prose text-body text-[color:var(--color-status-warning)]">{t('prSavedOmitted', { count: saved.omitted })}</p>}
    {saved && saved.ignored > 0 && <p role="status" className="max-w-prose text-body text-[color:var(--color-status-warning)]">{t('prSavedIgnored', { count: saved.ignored })}</p>}
    {matchedPulls?.saved && matchedPulls.saved.unsaved > 0 && <p role="status" className="max-w-prose text-body text-[color:var(--color-status-warning)]">{t('prSaveTooLarge', { count: matchedPulls.saved.unsaved })}</p>}
    {matchedPulls?.saved && matchedPulls.saved.evicted > 0 && <p role="status" className="max-w-prose text-body text-[color:var(--color-status-warning)]">{t('prSavedEvicted', { count: matchedPulls.saved.evicted })}</p>}
    {error && <div className="space-y-3" data-testid="briefing-error" data-briefing-error={error}><p role="status" className="max-w-prose text-body text-[color:var(--color-status-warning)]">{t(error)}</p>{failure?.response && <Button className="atlas-touch-floor atlas-touch-floor-wide" variant="outline" size="sm" onClick={event => openScope(event.currentTarget)}>{t('rejectedResponse')}</Button>}</div>}
    <div hidden={mode !== 'summary'} className="max-w-4xl space-y-7" data-testid="briefing-summary">
      <header className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0 space-y-2">
          <p className="text-label text-[color:var(--color-text-secondary)]">{commitOnly ? review('commitCount', { count: data.commits.length }) : matchedPulls ? t('sourceInventory', { commits: data.commits.length, prs: matchedPulls.descriptions.length }) : t('sourceInventoryUnchecked', { commits: data.commits.length })}</p>
          <h2 ref={resultRef} tabIndex={-1} id="git-briefing-title" className="text-display font-[var(--font-weight-strong)]">{api.stale ? t('periodPrevious') : current && !current.narrative.themes.length ? t('periodPartNoExplanation') : current && !current.overview && api.run ? t('periodPart', { number: current.index + 1, parts: api.run.plan.parts.length }) : t(current ? 'overviewReady' : 'summaryEmptyTitle')}</h2>
        </div>
        {current && actions('summary')}
      </header>
      {!current && <section aria-label={t('recentOriginals')} className="space-y-4" data-testid="briefing-recent-originals">
        <p className="text-label text-[color:var(--color-text-secondary)]">{t('originalsDisclaimer')}</p>
        <div className="divide-y divide-[color:var(--color-border-soft)] border-y border-[color:var(--color-border-soft)]">
          {recentSources.map(source => <RowButton key={source.id} tone="strong" hoverSurface="lift" hoverInk="strong" data-briefing-origin={source.id} onClick={event => openSource(source, null, event.currentTarget)}>
            <span className="min-w-0 flex-1 py-2"><span className="block break-words text-body">{source.title}</span><span className="block text-label text-[color:var(--color-text-secondary)]">{source.kind === 'pr' ? `PR #${source.id.split(':')[1]} · ${copyLabel(source)}` : t('commitIdentity', { hash: source.integration.slice(0, 8) })}</span></span><ChevronRight size={16} aria-hidden />
          </RowButton>)}
        </div>
        {displaySources.length > 5 && <Button className="atlas-touch-floor atlas-touch-floor-wide" variant="ghost" size="sm" onClick={showSourceList}>{t('allOriginals')}</Button>}
        <div className="border-t border-[color:var(--color-border-soft)] pt-4">{actions('summary')}</div>
      </section>}
    {current && <>
      <div className="divide-y divide-[color:var(--color-border-soft)]">{current.narrative.themes.map((theme, index) => <article key={index} className="min-w-0 space-y-4 py-7 first:pt-0" data-testid="briefing-theme">
        <h3 className="text-title font-[var(--font-weight-strong)]">{theme.title}</h3>
        {claim(theme.change)}
        {theme.reason && <div className="space-y-2 text-[color:var(--color-text-secondary)]"><h4 className="text-label font-[var(--font-weight-strong)]">{t('reasonLabel')}</h4>{claim(theme.reason)}</div>}

        {theme.limits.length > 0 && <div className="space-y-3 border-t border-[color:var(--color-border-soft)] pt-3 text-[color:var(--color-status-warning)]"><h4 className="text-label font-[var(--font-weight-strong)]">{t('limitsHeading')}</h4>{theme.limits.map((item, index) => <div key={index}>{authorRecord(item, 'limits')}</div>)}</div>}
        {theme.checks.length > 0 && <section aria-label={t('checksHeading')} data-testid="briefing-check-records" className="flex flex-wrap items-center gap-3 text-[color:var(--color-text-secondary)]"><h4 className="text-label font-[var(--font-weight-strong)]">{t('checksHeading')}</h4>{theme.checks.map((item, index) => <div key={index}>{authorRecord(item, 'checks')}</div>)}</section>}
      </article>)}</div>
      {current.narrative.themes.some(theme => !theme.reason || !theme.checks.length || !theme.limits.length) && <p className="max-w-prose text-body text-[color:var(--color-text-secondary)]">{t('recordingGaps')}</p>}
    </>}
    </div>
    <div hidden={mode !== 'sources'} className="space-y-5" data-testid="briefing-sources">
      <div hidden={Boolean(reader)} className="space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3"><h2 ref={originalsHeading} tabIndex={-1} className="text-display font-[var(--font-weight-strong)]">{t('sourceListTitle')}</h2>{actions('sources')}</header>
      <div ref={originalsList} className="max-w-4xl space-y-2">{displaySources.slice(0, visibleSources).map(source => <RowButton key={source.id} data-briefing-origin={source.id} onClick={event => openSource(source, null, event.currentTarget, true)}><span className="min-w-0 py-2"><span className="block break-words text-body">{source.title}</span><span className="block text-label text-[color:var(--color-text-secondary)]">{source.kind === 'pr' ? `PR #${source.id.split(':')[1]} · ${copyLabel(source)}` : source.integration.slice(0, 8)}{source.kind === 'commit' && matchedPulls?.uncheckedCommits.includes(source.integration) && ` · ${t('prUnchecked')}`}{api.coverage && !api.stale && ` · ${t(api.coverage.linked.has(source.id) ? 'includedSource' : api.coverage.sent.has(source.id) ? 'unexplainedSource' : api.coverage.uncertain.has(source.id) ? 'periodDeliveryUnknown' : 'excludedSource')}`}</span></span></RowButton>)}{displaySources.length > visibleSources && <Button className="atlas-touch-floor atlas-touch-floor-wide" variant="outline" size="sm" onClick={() => {
        setVisibleSources(visibleSources + 40);
        requestAnimationFrame(() => { const next = originalsList.current?.querySelectorAll<HTMLElement>('[data-control="row"]')[visibleSources]; next?.focus(); next?.scrollIntoView({ block: 'nearest' }); });
      }}>{t('moreSources', { count: Math.min(40, displaySources.length - visibleSources) })}</Button>}</div>
      </div>
    {reader && <section data-testid="briefing-original" ref={sourceRef} tabIndex={-1} aria-label={t('sourceHeading')} className="max-w-4xl space-y-4 rounded-panel border border-[color:var(--color-border-soft)] p-[var(--card-pad)]">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="min-w-0 flex-1 break-words text-title font-[var(--font-weight-strong)]">{reader.source.title}</h3><Button className="atlas-touch-floor atlas-touch-floor-wide" variant="ghost" size="sm" onClick={closeReader}>{t(reader.fromList ? 'backSources' : 'backSummary')}</Button></div>
      <p className="break-all font-mono text-label text-[color:var(--color-text-secondary)]">{reader.source.kind === 'pr' ? reader.source.version : t('sourceVersion', { hash: reader.source.integration.slice(0, 8), snapshot: reader.head.slice(0, 8) })}</p>
      {reader.source.kind === 'pr' && <p className="text-label text-[color:var(--color-text-secondary)]">{copyLabel(reader.source)} · {t('prVersion', { number: Number(reader.source.id.split(':')[1]), updatedAt: formatPrTime(reader.source.updatedAt ?? '', locale), fetchedAt: formatPrTime(reader.source.fetchedAt ?? '', locale) })} · {t('prSnapshotNote')}</p>}
      {!reader.source.text.trim() && <p role="status">{t('sourceUnavailableInline')}</p>}
      <OriginalSourceBody key={reader.id} readerId={reader.id} source={reader.source} passage={reader.passage} memory={memory} rawLabel={t('viewSourceText')} readingLabel={t('viewFormattedText')} />
      <div className="flex flex-wrap items-center gap-3">
        <Button className="atlas-touch-floor atlas-touch-floor-wide" variant="primary" size="sm" onClick={closeReader}>{t(reader.fromList ? 'backSources' : 'backSummary')}</Button>
        <Button className="atlas-touch-floor atlas-touch-floor-wide" variant="outline" size="sm" onClick={showSourceList}>{t('sourceList')}</Button>
        <Button className="atlas-touch-floor atlas-touch-floor-wide" variant="outline" size="sm" disabled={api.stale} onClick={onReadCode}>{t('readPeriodCode')}</Button>
        {reader.source.url && <a href={reader.source.url} target="_blank" rel="noopener noreferrer" className={controlClass({ shape: 'chip', hoverSurface: 'lift', hoverInk: 'strong' })}>{reader.source.url}</a>}
      </div>
    </section>}
    </div>
    <Dialog open={scopeOpen} onClose={closeScope} labelledBy={scopeId} size="md" testId="briefing-coverage-dialog">
      <div className="flex items-center justify-between gap-3"><h2 id={scopeId} className="text-title font-[var(--font-weight-strong)]">{t('scopeTitle')}</h2><Button className="atlas-touch-floor atlas-touch-floor-wide" variant="ghost" size="sm" onClick={closeScope}>{t('closeScope')}</Button></div>
      <div className="max-h-[70vh] space-y-6 overflow-y-auto pb-4 pt-5">
        <section className="space-y-3"><h3 className="text-body-lg font-[var(--font-weight-strong)]">{t('collectionHeading')}</h3><p>{t('sourceCount', { count: data.commits.length })}{matchedPulls && ` · ${t('prCount', { count: matchedPulls.descriptions.length })}`}</p>{!commitOnly && prMessages}</section>
        <section className="space-y-3 border-t border-[color:var(--color-border-soft)] pt-5"><h3 className="text-body-lg font-[var(--font-weight-strong)]">{t('processingHeading')}</h3>{api.run ? <PeriodRunStatus api={api} detail /> : <p>{t('summaryNotStarted')}</p>}
          <PeriodRunDetails api={api} readSource={(source, id, button) => { setScopeOpen(false); openSource(source, id, button); }} select={value => { setReader(null); api.select(value); setScopeOpen(false); onMode('summary'); requestAnimationFrame(() => { resultRef.current?.focus(); resultRef.current?.scrollIntoView({ block: 'start' }); }); }} />
        </section>
        <section className="space-y-3 border-t border-[color:var(--color-border-soft)] pt-5"><p>{t('attribution')}</p>{current && current.narrative.themes.map((theme, index) => <div key={index}><h3 className="font-[var(--font-weight-strong)]">{theme.title}</h3>{(!theme.reason || !theme.checks.length || !theme.limits.length) && <p>{t('notRecorded', { fields: [!theme.reason && t('reasonLabel'), !theme.checks.length && t('checksLabel'), !theme.limits.length && t('limitsLabel')].filter(Boolean).join(' · ') })}</p>}</div>)}</section>
        {failure?.response && <section className="space-y-3 border-t border-[color:var(--color-border-soft)] pt-5"><h3 className="text-body-lg font-[var(--font-weight-strong)]">{t('rejectedResponse')}</h3><p>{t('rejectedResponseNote')}</p><pre className="whitespace-pre-wrap break-words font-mono text-body">{failure.detail}{'\n'}{failure.response}</pre></section>}
      </div>
    </Dialog>
    <PeriodPlanDialog clearedAt={clearedAt} preview={api.preview} connection={local} close={api.closePreview} start={() => { setReader(null); api.start(); }} />
  </section>;
}
