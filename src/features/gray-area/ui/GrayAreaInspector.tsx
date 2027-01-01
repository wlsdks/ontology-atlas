import { ChevronLeft } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { AnalysesRead } from '@/entities/analysis-record';
import type { RecordedAnalysis } from '@/shared/contract/vault';
import { cn } from '@/shared/lib/cn';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import type { GrayAreaSnapshot } from '../model/tauri-gray-area';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { Button, CloseButton, IconButton, Surface } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { viewMemoryKey } from '../model/check/forget';
import { useGrayAreaCheck, type GrayAreaSelection } from '../model/check/use-gray-area-check';
import { buildGrayAreaCandidates, findingKey, type GrayAreaCandidate } from '../model/candidates';
import { buildGrayAreaInvestigation, isChangeUnread, sentCode } from '../model/investigation';
import { latestInvestigationMatch, parseInvestigationPacket } from '../model/investigation-record';
import { improvementRequest } from '../model/investigation/improvement-request';
import type { GrayAreaAgent } from '../model/investigation/run';
import { AnswerBlock } from './ask/AnswerBlock';
import { AskBlock } from './ask/AskBlock';
import { RunBlock } from './ask/RunBlock';
import { CheckEvidence } from './CheckEvidence';
import { FindingList } from './FindingList';
import { FindingPage } from './finding/FindingPage';
import { LeftOutDocuments } from './LeftOutDocuments';
import { checkingLabel, DatesNote, DIVIDER, NOTE, SECONDARY, useConceptNames } from './panel-parts';
import { CheckFailed, FirstStep, NoFolder, NothingFound } from './PanelStates';
import { useInspectorClearance } from './use-inspector-clearance';

/** A review a person wrote here, by document: the panel compares identity, never what is in it. */
export type GrayAreaReviews = Readonly<Record<string, unknown>>;

export interface GrayAreaInspectorProps {
  open: boolean;
  vaultPath: string | null;
  selection: GrayAreaSelection;
  /** Changes whenever a document of the folder does. */
  revision: string;
  /** The reviews written in this run, and whether one is being written. */
  reviews: GrayAreaReviews;
  reviewing: boolean;
  history: AnalysesRead | null;
  agent: GrayAreaAgent;
  /** What a concept the check did not read is called. */
  nameOf: (slug: string) => string;
  onClose: () => void;
  onExited?: () => void;
  onFocus: (row: GrayAreaCandidate) => void;
  /** Asks for other concepts; `agreed` is the code folder a press already let the check read. */
  onNarrowScope: (agreed: string | null) => void;
  /** Draws the way to connect the project's code folder; `onConnected` hears which one it is now. */
  connectCode?: (way: { isChecking: boolean; onConnected: (rootPath: string) => void }) => ReactNode;
  /** Whether the check stands, or a failure is all the panel has to say. */
  onStands?: (stands: boolean) => void;
  onEdit: (slug: string) => void;
  onStillRight: (slug: string, name: string) => void;
  onAddRelation?: (row: GrayAreaCandidate) => void;
  /** Sends a text to the agent. */
  onAnalyze?: GrayAreaRequest;
  /** Puts a text in the conversation, not sent. Absent while nobody there could answer. */
  onPrepare?: GrayAreaRequest;
  /** The whole message a request goes out as; `asksFix` for one that asks for the sentence to change. */
  asSent?: (request: string, row: GrayAreaCandidate, asksFix: boolean) => string;
}

/** `answer` is the one that a request for the sentence to change rests on. */
type GrayAreaRequest = (request: string, row: GrayAreaCandidate, snapshot: GrayAreaSnapshot, sourcePath: string, answer?: RecordedAnalysis) => void;
const plain = (request: string) => request;

/** What the person was looking at in the panel, kept while they are on another screen. */
interface View {
  page: string | null;
  dismissed: readonly string[];
}
const FIRST_VIEW: View = { page: null, dismissed: [] };

const ACTION = 'min-w-0 flex-auto px-2';

/** One opening of the check, from its first step to the last finding answered. */
export function GrayAreaInspector(props: GrayAreaInspectorProps) {
  return <Panel key={props.selection.key} {...props} />;
}

function Panel({
  open, vaultPath, selection, revision, reviews, reviewing, history, agent, nameOf, onClose, onExited, onFocus, onNarrowScope,
  connectCode, onStands, onEdit, onStillRight, onAddRelation, onAnalyze, onPrepare, asSent = plain,
}: GrayAreaInspectorProps) {
  const t = useTranslations('grayArea');
  const panelRef = useInspectorClearance();
  const check = useGrayAreaCheck({ shown: open, vaultPath, selection, revision, ownWrites: reviews, writing: reviewing });
  const { snapshot, stale } = check;
  const failed = check.stop !== null || check.access !== null;
  const tellStands = useLatestRef(onStands);
  useEffect(() => { if (open) tellStands.current?.(!failed); }, [failed, open, tellStands]);
  const [view, setView] = useArrivalMemory<View>(vaultPath ? viewMemoryKey(selection) : null, FIRST_VIEW);
  const names = useConceptNames(snapshot, nameOf);
  const [asking, setAsking] = useState(false);
  const [acting, setActing] = useState<'review' | 'other' | null>(null);
  /** Two presses in one frame are one act. */
  const actingNow = useRef(false);
  /** The documents marked here, with the review each had before the press. */
  const [marked, setMarked] = useState<GrayAreaReviews>({});
  const closeRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const listScroll = useRef(0);
  const [returnKey, setReturnKey] = useState<string | null>(null);

  const all = useMemo(() => (snapshot ? buildGrayAreaCandidates(snapshot) : []), [snapshot]);
  const isMarked = (slug: string) => slug in marked && reviews[slug] !== undefined && reviews[slug] !== marked[slug];
  const standing = all.filter((row) => !(row.kind === 'changed-source' && isMarked(row.slug)));
  const rows = standing.filter((row) => !view.dismissed.includes(findingKey(row)));
  const hidden = standing.length - rows.length;
  const page = view.page === null ? null : rows.find((row) => findingKey(row) === view.page) ?? null;
  const pageKey = page ? findingKey(page) : null;
  const sourcePath = check.scope?.sourcePath ?? '';

  // A finding that was answered, or that no later check has, is no place to stay on.
  const gone = snapshot !== null && view.page !== null && page === null;
  useEffect(() => { if (gone) setView({ ...view, page: null }); }, [gone, setView, view]);

  /** What was hidden or marked by hand comes back when a new check still finds it. */
  const checkAgain = () => {
    setMarked({});
    setView({ ...view, dismissed: [] });
    void check.checkAgain();
  };
  const toList = () => {
    setReturnKey(pageKey);
    setAsking(false);
    setView({ ...view, page: null });
  };
  const openPage = (row: GrayAreaCandidate) => {
    listScroll.current = bodyRef.current?.scrollTop ?? 0;
    setAsking(false);
    setView({ ...view, page: findingKey(row) });
  };
  useEscapeLayer({ open, onEscape: () => { if (pageKey) toList(); else onClose(); } });

  // Focus follows the swap between the list and a page. Opening the panel gives it to Close.
  const shownPage = useRef<string | null | undefined>(undefined);
  useLayoutEffect(() => {
    if (!open) return;
    const before = shownPage.current;
    shownPage.current = pageKey;
    if (before === pageKey) return;
    const body = bodyRef.current;
    if (pageKey) {
      if (body) body.scrollTop = 0;
      backRef.current?.focus({ preventScroll: true });
    } else if (before === undefined) {
      closeRef.current?.focus({ preventScroll: true });
    } else {
      if (body) body.scrollTop = listScroll.current;
      if (!panelHoldsFocus(closeRef.current)) titleRef.current?.focus({ preventScroll: true });
    }
  }, [open, pageKey]);
  const returnTo = useMemo(() => returnKey === null ? null : {
    key: returnKey,
    ref: (row: HTMLElement | null) => { row?.focus({ preventScroll: true }); },
  }, [returnKey]);

  /** The act, once the files are shown to be the ones on screen; else the panel says they moved on. */
  const guarded = async (act: (now: GrayAreaSnapshot) => void | Promise<void>, as: 'review' | 'other' = 'other') => {
    if (actingNow.current) return;
    actingNow.current = true;
    setActing(as);
    try {
      const now = await check.current();
      if (now) await act(now);
    } finally {
      actingNow.current = false;
      setActing(null);
    }
  };

  const codeUnread = snapshot !== null && page !== null && isChangeUnread(snapshot, page);
  const { projectUid } = selection;
  const request = snapshot && page ? buildGrayAreaInvestigation(snapshot, page, projectUid ? { projectUid, explicit: true } : undefined) : null;
  const packet = request ? parseInvestigationPacket(request) : null;
  const match = packet && history?.kind === 'read' ? latestInvestigationMatch(history.runs, packet) : null;
  const run = agent.run && agent.run.finding === pageKey ? agent.run : null;
  /** One question at a time: the agent is busy for this finding while it works on another one's. */
  const asked = run === null && agent.run?.state === 'running' ? { ...agent, busy: true } : agent;
  /** The folder's record holds this question's answer. A whole one counts over the end the panel last heard; a stopped turn is recorded too. */
  const recorded = run !== null && match !== null && Date.parse(match.run.createdAt) >= run.startedAt
    && (run.state === 'answered' || match.run.origin.outcome === 'completed');

  const askLabel = agent.label ? t('askBtn', { agent: agent.label }) : t('askBtnNone');
  const askButton = (
    <Button variant="outline" size="sm" className={cn(ACTION, asking && 'bg-[color:var(--map-panel-row-active)] hover:bg-[color:var(--map-panel-row-active)]')}
      aria-expanded={asking} disabled={run?.state === 'running'} onClick={() => setAsking(!asking)}><span className="truncate">{askLabel}</span></Button>
  );
  const hide = () => {
    if (!pageKey) return;
    setAsking(false);
    setReturnKey(null);
    setView({ page: null, dismissed: [...view.dismissed, pageKey] });
  };

  let title: ReactNode = t('entry');
  let subtitle: ReactNode = null;
  let body: ReactNode;
  let foot: ReactNode = null;
  if (!vaultPath) {
    body = <NoFolder />;
  } else if (failed) {
    body = (
      <CheckFailed
        check={check} projectName={selection.projectName} onNarrowScope={() => onNarrowScope(check.agreedFolder())}
        connect={connectCode?.({ isChecking: check.checking, onConnected: check.connected })}
      />
    );
  } else if (!snapshot) {
    body = <FirstStep check={check} selection={selection} />;
  } else if (page) {
    title = names(page.slug);
    body = (
      <div className="space-y-5 px-4 py-4" data-testid="gray-area-finding" data-kind={page.kind}>
        <FindingPage key={pageKey} snapshot={snapshot} row={page} nameOf={names} onShowOnMap={() => onFocus(page)} onReadChange={check.readChange} />
      </div>
    );
    let block: ReactNode = null;
    if (run?.state === 'running') block = <RunBlock run={run} agent={agent} />;
    else if (asking) {
      block = <AskBlock
        agent={asked} busy={acting !== null} code={sentCode(snapshot, page)} prompt={codeUnread || !request ? null : asSent(request, page, false)}
        onSend={onAnalyze && packet ? () => void guarded((now) => {
          // What is sent is what was shown: a check read again meanwhile has another text.
          if (now.snapshotId !== snapshot.snapshotId) return;
          setAsking(false);
          onAnalyze(request!, page, now, sourcePath);
        }) : undefined}
        onCopy={() => copyText(asSent(request ?? '', page, false))}
        onDraft={onPrepare && !asked.busy ? () => void guarded((now) => {
          setAsking(false);
          onPrepare(buildGrayAreaInvestigation(now, page), page, now, sourcePath);
        }) : undefined}
      />;
    } else if (run && !recorded) block = <RunBlock run={run} agent={agent} />;
    else if (match) {
      const send = onAnalyze ?? onPrepare;
      const fixRequest = improvementRequest(request!, match.run);
      block = <AnswerBlock
        key={`${match.run.id}:${match.status}`} match={match} agentLabel={agent.label ?? t('anAgent')} onOpenChat={agent.onOpenChat} busy={acting !== null}
        fix={send && !asked.busy && match.status === 'current' && match.run.origin.outcome === 'completed' ? {
          promptWith: (answer) => asSent(improvementRequest(request!, { ...match.run, answer }), page, true),
          onAsk: () => void guarded((now) => { if (now.snapshotId === snapshot.snapshotId) send(fixRequest, page, now, sourcePath, match.run); }),
        } : undefined}
      />;
    }
    const isLink = page.kind === 'missing-link';
    const edit = <Button variant="outline" size="sm" className={ACTION} onClick={() => onEdit(page.slug)}><span className="truncate">{t('edit')}</span></Button>;
    // A question under way outlasts the check it was asked from: its progress and its Stop stay.
    if (stale && run?.state !== 'running') block = null;
    const answered = block ? <div data-answer-room className={cn('max-h-[45vh] shrink-0 overflow-y-auto border-t p-4', DIVIDER)}>{block}</div> : null;
    foot = stale ? answered : <>
      {answered}
      <div className={cn('shrink-0 space-y-2 border-t px-4 py-3', DIVIDER)}>
        <div className="flex gap-2">
          {isLink
            ? <Button variant="outline" size="sm" className={ACTION} disabled={!onAddRelation} onClick={() => onAddRelation?.(page)}><span className="truncate">{t('addRel')}</span></Button>
            : edit}
          {page.kind === 'changed-source'
            ? <Button variant="outline" size="sm" className={ACTION} busy={reviewing || acting === 'review'} busyLabel={t('saving')} disabled={codeUnread} onClick={() => void guarded(() => {
              setMarked({ ...marked, [page.slug]: reviews[page.slug] });
              onStillRight(page.slug, names(page.slug));
            }, 'review')}><span className="truncate">{t('right')}</span></Button>
            : <Button variant="outline" size="sm" className={ACTION} onClick={hide}>{t('hide')}</Button>}
          {askButton}
        </div>
        <p className={cn(NOTE, 'break-keep')}>{t(page.kind === 'changed-source' ? 'rightNote' : 'hideNote')}</p>
      </div>
    </>;
  } else {
    const set = selection.label;
    const named = { set: set ? 'yes' : 'none', name: set ?? '' };
    const nothing = rows.length === 0;
    title = nothing ? t(snapshot.coverage.dates !== 'compared' ? 'datesTitle' : snapshot.coverage.importsAvailable ? 'noneTitle' : 'noImportsTitle', named) : t('title', { ...named, count: rows.length });
    if (!nothing) subtitle = t(rows.every((row) => row.kind === 'changed-source') ? 'lead' : 'leadMixed');
    body = <>
      {nothing ? <NothingFound check={check} snapshot={snapshot} settled={all.length > 0} onAgain={checkAgain} /> : null}
      {!nothing || hidden > 0 ? (
        <FindingList snapshot={snapshot} rows={rows} nameOf={names} onOpen={openPage} returnTo={returnTo} hidden={hidden} onRestore={() => setView({ ...view, dismissed: [] })} />
      ) : null}
      {nothing ? null : <DatesNote coverage={snapshot.coverage} className={cn(NOTE, 'block border-t px-4 py-3', DIVIDER)} />}
      {snapshot.leftOut?.length ? <div className={cn('border-t px-4 py-3.5', DIVIDER)}><LeftOutDocuments documents={snapshot.leftOut} /></div> : null}
      {history?.kind === 'unreadable' || (history?.kind === 'read' && (history.hasOlder || history.damaged > 0))
        ? <p className={cn(NOTE, 'break-keep border-t px-4 py-3', DIVIDER)}>{t('continuation.historyLimited')}</p>
        : null}
      {history?.kind === 'read' && history.newer > 0
        ? <p className={cn(NOTE, 'break-keep border-t px-4 py-3', DIVIDER)}>{t('continuation.historyNewer', { count: history.newer })}</p>
        : null}
    </>;
    foot = <CheckEvidence snapshot={snapshot} sourcePath={sourcePath} rows={rows} />;
  }

  return (
    <Surface
      ref={panelRef} open={open} onExited={onExited} as="aside" role="region" aria-labelledby="gray-area-title" origin="top right"
      data-testid="gray-area-inspector" data-fixed-surface-role="selected-node-inspector" data-topology-camera-obstacle="side-panel"
      className="topology-ui-scale pointer-events-auto fixed inset-x-auto right-[var(--topology-node-popover-right-inset)] top-[var(--topology-node-popover-top)] z-40 flex max-h-[var(--map-panel-max-height)] w-[var(--map-panel-width)] flex-col overflow-hidden rounded-panel border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] shadow-[var(--shadow-elevation-dock-side)]"
    >
      <header className={cn('flex shrink-0 items-start gap-2 border-b p-4', DIVIDER)}>
        {page ? <IconButton ref={backRef} size="md" hoverInk="strong" hoverSurface="lift" className="-my-1 -ml-1.5" label={t('back')} onClick={toList}><ChevronLeft size={ICON_SIZE.lg} aria-hidden /></IconButton> : null}
        <div className="min-w-0 flex-1">
          <h2 id="gray-area-title" ref={titleRef} tabIndex={-1} className="break-words text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)] focus-visible:outline-hidden">{title}</h2>
          {subtitle ? <p className={cn(NOTE, 'mt-1 break-keep')}>{subtitle}</p> : null}
        </div>
        <CloseButton ref={closeRef} className="-my-1.5 -mr-1.5" label={t('close')} onClick={onClose} />
      </header>
      <div ref={bodyRef} data-testid="gray-area-body" className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto overscroll-contain">{body}</div>
      {foot}
      {stale && snapshot ? (
        <div data-testid="gray-area-stale" className={cn('shrink-0 space-y-2 border-t px-4 py-3', DIVIDER)}>
          <p role="status" className={cn(SECONDARY, 'break-keep')}>{t('stale')}</p>
          <Button variant="outline" size="sm" busy={check.checking} busyLabel={checkingLabel(t, check.checkingFor)} onClick={checkAgain}>{t('refresh')}</Button>
        </div>
      ) : null}
    </Surface>
  );
}

/** Whether focus already stands on something in the panel, such as the row a person came back to. */
function panelHoldsFocus(close: HTMLButtonElement | null): boolean {
  const panel = close?.closest('aside');
  return Boolean(panel?.contains(document.activeElement) && document.activeElement !== document.body);
}
