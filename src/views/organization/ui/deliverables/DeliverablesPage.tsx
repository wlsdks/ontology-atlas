import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { PenLine, Plug } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import type { TalkEvent, TalkTurnCompletion, TalkTurnStart } from '@/features/agent-talk';
import { useDataSourceMode, useLocalVaultActions, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { appLocaleOf } from '@/i18n/locales';
import { useOpenWhereWaiting } from '@/shared/lib/agent-chat/open-where-waiting';
import { AGENTS_CHAT_ADDRESS, DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { turnScreen, useActiveTurn, useTurnStage, useWorkRunSnapshot, workRuns, type TurnWorkReport } from '@/features/work-run';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { useRevealFailure } from '@/shared/lib/failures/reveal-failure';
import { cn } from '@/shared/lib/cn';
import { documentNotice } from '@/shared/ui/toast/document-notice';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import type {
  Deliverable,
  DeliverableAnswer,
  DeliverableCite,
  DeliverableKind,
  DeliverableLine,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Button, buttonVariants, controlClass, FeatureStage, HEADER_CONTROL, PageHeaderBar, useToast, WaitStage } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { StartStage, UnreadFilesNote } from '@/widgets/organization-claim';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import {
  ORGANIZATION_TURN_SILENCE_MS,
  OrganizationAgentDock,
  OrganizationConversationDoor,
  organizationKeepKey,
  type OrganizationRequestKind,
  type OrganizationTurnWrite,
  stopConversationTurn,
  turnToolEvents,
  useChatWidth,
  useLendsItsDock,
  useOrganizationAgent,
} from '@/widgets/agent-talk-panel';

import {
  buildFixDeliverableRequest,
  buildFixShapeRequest,
  buildWriteDeliverableRequest,
  isMarkedForFixing,
} from '../../lib/deliverables/deliverable-requests';
import { isOutsideDeliverables } from '../../lib/deliverables/deliverable-write-scope';
import { takeCopyWarning } from '../../model/deliverables/copy-warning';
import { isForCustomer } from '../../model/deliverables/deliverable-kinds';
import {
  deliverableMarkdown,
  placesHoldingCopy,
  linesOf,
  nextDeliverablePath,
} from '../../model/deliverables/deliverable-text';
import { useDeliverables } from '../../model/deliverables/use-deliverables';
import { useOpenedGone } from '../../model/use-opened-gone';
import { factName, relationLabel as labelOfRelation, type RelationWords } from '@/shared/lib/organization/relation-label';
import { holderUnread } from '@/shared/lib/organization/unread-files';
import { useOrganizationReport } from '../../model/use-organization-report';
import { todayStamp, useOrganizationOverview } from '../../model/use-organization-overview';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { useOrganizationFolderOpen } from '../../model/use-organization-folder-open';
import { fileManager } from '@/shared/lib/desktop-shell/file-manager';
import { OrganizationReport } from '../OrganizationReport';
import type { ReportLineTarget } from '../ReportSections';
import { DeliverableDocument, DeliverableProblem, lineKey, type LineAddress } from './DeliverableDocument';
import { DeliverableLinePanel } from './DeliverableLinePanel';
import { DeliverableList, type DeliverableSelection } from './DeliverableList';
import { WriteKindMenu } from './WriteKindMenu';

interface StartingRequest {
  rootPath: string;
  kind: OrganizationRequestKind;
  text: string;
  /** The deliverable the turn writes. */
  path: string;
  /** A rewrite of a file that breaks the shape, which may carry any deliverable name. */
  shapeFix?: true;
  /** The kind the turn writes; none for a shape fix of a file that names no kind. */
  deliverableKind: DeliverableKind | null;
}

const REPORT: DeliverableSelection = { kind: 'report' };

/** The deliverables' mark, large, on its stages. */
function DeliverablesArtwork() {
  return (
    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
      <PenLine size={96} strokeWidth={1.25} aria-hidden />
    </div>
  );
}

/**
 * What the engineer sends, drafted from the organization folder: "Where things stand" (the
 * computed report) and the deliverables at the left, the one selected at the right, each line with
 * what it rests on in its margin. Writing one and fixing its marked lines are agent turns in the dock.
 */
export function DeliverablesPage() {
  const t = useTranslations('organization');
  const tSwitch = useTranslations('vaultSwitch');
  const tConnect = useTranslations('agentConnect');
  const locale = useLocale();
  const toast = useToast();
  const revealFailure = useRevealFailure();
  const navigate = useNavigate();
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const { markSelfWrite } = useLocalVaultActions();
  const folder = useVaultSessionIdentityScope();
  const shape = useOrganizationFolderOpen();
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const organizationFolder = shape === 'organization';
  const today = todayStamp();

  const folderTurnActive = useActiveTurn(folder) !== null;
  const [turnRootPath, setTurnRootPath] = useState<string | null>(null);
  const [starting, setStarting] = useState<StartingRequest | null>(null);
  const startingRef = useRef<StartingRequest | null>(null);
  const startingHere = starting !== null && starting.rootPath === rootPath ? starting : null;
  const [writing, setWriting] = useState<{ rootPath: string; path: string; kind: DeliverableKind } | null>(null);
  const running = (rootPath !== null && turnRootPath === rootPath) || folderTurnActive || startingHere !== null;

  const { overview, failed, readNow } = useOrganizationOverview(organizationFolder ? rootPath : null, vault.manifest, running);
  const deliverables = useDeliverables(organizationFolder ? rootPath : null, overview);
  const items = useMemo(() => deliverables.read?.items ?? [], [deliverables.read]);
  const documents = deliverables.read?.documents ?? new Map<string, Deliverable>();

  // The document and its pressed line wait for the person's return, by Back or by the menu.
  const [chosen, setChosen] = useArrivalMemory<DeliverableSelection>(rootPath && `${rootPath}:deliverables-document`, REPORT);
  // Until the list is read nothing says the chosen file is gone, so it is waited for.
  const standing = chosen.kind === 'report' || (deliverables.read === null && !deliverables.failed) || items.some((item) => item.path === chosen.path);
  const selection = standing ? chosen : REPORT;
  const selected = selection.kind === 'deliverable' ? documents.get(selection.path) ?? null : null;
  const [pressed, setPressed] = useArrivalMemory<{ path: string; address: LineAddress } | null>(rootPath && `${rootPath}:deliverables-line`, null);
  const pressedLine = selected && pressed && pressed.path === selected.path
    ? selected.sections[pressed.address.section]?.lines[pressed.address.line] ?? null
    : null;
  const select = (next: DeliverableSelection) => {
    setChosen(next);
    setPressed(null);
  };
  const isListed = useMemo(() => {
    if (deliverables.read === null) return null;
    const listed = new Set(items.map((item) => item.path));
    return (path: string) => listed.has(path);
  }, [deliverables.read, items]);
  useOpenedGone({
    folder: rootPath,
    opened: chosen.kind === 'report' ? null : { key: chosen.path, title: items.find((item) => item.path === chosen.path)?.title ?? chosen.path.slice(chosen.path.lastIndexOf('/') + 1) },
    isListed,
    onGone: ({ key, title }) => {
      toast.show(t('deliverables.openedGone', { title }), 'info', undefined, { offer: documentNotice(key) });
      select(REPORT);
    },
  });

  const { report, failed: reportFailed, readNow: readReportNow } = useOrganizationReport(
    rootPath,
    overview,
    organizationFolder && selection.kind === 'report' && !failed,
    running,
  );
  // Nobody standing as a holder is no finding while the holder's own file could not be read.
  const shownReport = useMemo(() => {
    const unread = holderUnread(overview?.problems ?? []);
    return report && unread.size > 0 ? { ...report, heldByNoOne: report.heldByNoOne.filter((holding) => !unread.has(holding.slug)) } : report;
  }, [overview, report]);
  const pageScroll = useKeptScroll(rootPath && `${rootPath}:deliverables:${selection.kind === 'report' ? 'report' : selection.path}`);
  const relationLabel = useCallback((says: string) => labelOfRelation(says, t.raw('relations') as RelationWords), [t]);
  const answerLabel = useCallback(
    (says: string, answer: string) => (says === 'state' && t.has(`states.${answer}`) ? t(`states.${answer}`) : answer),
    [t],
  );
  // The standing claims behind a cited answer, so the panel can open each one's source with its quote.
  const claimsBehind = useCallback((cite: DeliverableCite, answer: DeliverableAnswer) => {
    const relation = overview?.documents.find((doc) => doc.slug === cite.slug)?.relations.find((one) => one.says === cite.says);
    const standing = relation?.answers.find((one) => one.standing && one.answer === answer.answer && one.to === answer.to);
    return standing ? standing.claims.filter((claim) => claim.ruledOut === null) : [];
  }, [overview]);
  const placeLabel = useCallback((cite: DeliverableCite) => {
    const fact = factName(cite.says);
    return `${cite.title || cite.slug} · ${fact ?? relationLabel(cite.says)}`;
  }, [relationLabel]);
  const openReportLine = (target: ReportLineTarget) => {
    void navigate({ to: '/$locale/organization/', params: { locale: appLocaleOf(locale) }, search: { view: 'list', document: target.slug, says: target.relation ?? undefined } });
  };

  const agent = useOrganizationAgent(rootPath);
  useOpenWhereWaiting(agent.runtime ? rootPath : null, DESTINATION_ADDRESS.deliverables, () => agent.setOpen(true), agent.open);
  const chatWidth = useChatWidth();
  const owner = `deliverables:${rootPath ?? ''}:${agent.runtime?.id ?? ''}`;
  useTurnStage(owner, agent.open);
  // A deliverable turn's card opens this screen; its conversation stands in the dock.
  const snapshot = useWorkRunSnapshot();
  const { setOpen: setDockOpen } = agent;
  useEffect(() => {
    const door = snapshot.turnDoor;
    const entry = door ? snapshot.runs.get(`turn:${door.turnId}`) : null;
    if (!door || entry?.kind !== 'turn' || turnScreen(entry.run) !== 'deliverables' || entry.run.folder !== folder) return;
    workRuns.takeTurnDoor(door.turnId);
    setDockOpen(true);
  }, [folder, setDockOpen, snapshot]);
  useLendsItsDock(agent.route === 'unavailable' && organizationFolder);
  const dockReady = agent.route === 'agent' && Boolean(agent.runtime && rootPath) && organizationFolder;
  // Detecting the agent is a moment, not a refusal: it says so; only with none set up does it offer the setup.
  const agentConnecting = organizationFolder && !dockReady && agent.route !== 'unavailable';
  // Until the list is read nothing says which names are taken, so no new deliverable is named yet.
  const listRead = deliverables.read !== null
    ? { state: 'read' as const }
    : deliverables.failed ? { state: 'failed' as const, reason: deliverables.failedReason } : { state: 'reading' as const };
  const agentMissing = organizationFolder && !running && listRead.state === 'read' && !dockReady && !agentConnecting;
  const blockedReason = running
    ? t('turnRunning')
    : listRead.state !== 'read'
      ? t(listRead.state === 'failed' ? 'deliverables.listFailed' : 'deliverables.listReading')
      : dockReady ? null : agentConnecting ? tConnect('connecting') : tConnect('title');

  const { start: startAgent, withdraw, goesOn } = agent;
  const send = useCallback((next: StartingRequest, shown: string) => {
    startingRef.current = next;
    setStarting(next);
    startAgent(next.text, shown, next.kind);
  }, [startAgent]);
  const kindName = (kind: DeliverableKind) => t(`deliverables.kinds.${kind}.name`);
  const startWrite = (kind: DeliverableKind) => {
    if (!rootPath || !overview || blockedReason) return;
    const path = nextDeliverablePath(kind, today, items.map((item) => item.path));
    const text = buildWriteDeliverableRequest({ vaultRoot: rootPath, kind, path, today, overview, locale });
    send({ rootPath, kind: 'write-deliverable', text, path, deliverableKind: kind }, t('deliverables.writeLine', { kind: kindName(kind) }));
  };
  const startFix = (deliverable: Deliverable) => {
    if (!rootPath || !overview || blockedReason || !deliverable.type) return;
    const lines = linesOf(deliverable).filter(isMarkedForFixing);
    if (lines.length === 0) return;
    const text = buildFixDeliverableRequest({ vaultRoot: rootPath, kind: deliverable.type, path: deliverable.path, overview, lines, locale });
    send({ rootPath, kind: 'fix-deliverable', text, path: deliverable.path, deliverableKind: deliverable.type }, t('deliverables.fixLine', { count: lines.length }));
  };
  // A file that breaks the shape is rewritten into it by the same door as a fix: its kind if it
  // names one, otherwise the agent chooses one of the three by the content and says which.
  const startFixShape = (deliverable: Deliverable) => {
    if (!rootPath || blockedReason || !deliverable.problem) return;
    const text = buildFixShapeRequest({ vaultRoot: rootPath, path: deliverable.path, kind: deliverable.type, problem: deliverable.problem, locale });
    send({ rootPath, kind: 'fix-deliverable', text, path: deliverable.path, deliverableKind: deliverable.type, shapeFix: true }, t('deliverables.fixShapeLine'));
  };
  const openingNonce = agent.openingRequest?.nonce ?? null;
  const giveBackRequest = useCallback((nonce: number) => {
    if (nonce !== openingNonce || startingRef.current === null) return;
    startingRef.current = null;
    setStarting(null);
    withdraw(nonce);
  }, [openingNonce, withdraw]);
  const closeDock = () => {
    if (openingNonce !== null) giveBackRequest(openingNonce);
    agent.setOpen(false);
  };

  // Read when a turn ends, which a render long before it closed over.
  const openRootRef = useRef(rootPath);
  useEffect(() => {
    openRootRef.current = rootPath;
  }, [rootPath]);
  const readDeliverablesNow = deliverables.readNow;
  const handleTurnStarted = useCallback((start: TalkTurnStart) => {
    const pending = startingRef.current?.text === start.text ? startingRef.current : null;
    if (pending) {
      startingRef.current = null;
      setStarting(null);
    }
    const startedIn = start.vaultRoot;
    setTurnRootPath(startedIn);
    if (pending && startedIn && pending.kind === 'write-deliverable' && pending.deliverableKind) setWriting({ rootPath: startedIn, path: pending.path, kind: pending.deliverableKind });
    // Registered as Organization's read is: the rail rings, the board shows it, and it holds the
    // folder as its one writer, so neither screen starts a second turn beside it.
    const turnId = startedIn
      ? workRuns.beginTurn({
          folder,
          folderName: vault.handle?.name ?? '',
          owner,
          runtimeId: start.runtimeId,
          agent: agent.runtime?.label ?? '',
          door: pending ? pending.kind : 'typed-deliverables',
          request: pending ? '' : start.text,
          rewrites: pending?.shapeFix ? pending.path : undefined,
          startedAt: Date.now(),
          stop: () => stopConversationTurn(organizationKeepKey(startedIn, start.runtimeId)),
        })
      : null;
    return async (completion: TalkTurnCompletion) => {
      if (turnId !== null && startedIn) {
        workRuns.finishTurn(turnId, { outcome: completion.outcome, events: turnToolEvents(completion), vaultRoot: startedIn }, Date.now());
      }
      setTurnRootPath((current) => (current === startedIn ? null : current));
      try {
        if (!startedIn || openRootRef.current !== startedIn) return;
        if (pending && goesOn(openingNonce)) {
          startingRef.current = pending;
          setStarting(pending);
          return;
        }
        await readNow();
        const after = await readDeliverablesNow();
        // The document the turn wrote is selected, as it now reads.
        if (pending && after?.items.some((item) => item.path === pending.path)) {
          setChosen({ kind: 'deliverable', path: pending.path });
          setPressed(null);
        }
      } finally {
        setWriting((current) => (current?.rootPath === startedIn ? null : current));
      }
    };
  }, [agent.runtime?.label, folder, goesOn, openingNonce, owner, readDeliverablesNow, readNow, setChosen, setPressed, vault.handle?.name]);
  const observeWork = useCallback((work: TurnWorkReport | null) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null) workRuns.observeTurnWork(turnId, work, Date.now());
  }, [owner]);
  // A deliverable this page's turn writes is shown here, not announced by the folder's change toasts.
  const markOwnDeliverable = useCallback((path: string | null) => {
    const relative = rootPath && path?.startsWith(`${rootPath}/`) ? path.slice(rootPath.length + 1) : null;
    if (relative?.startsWith('deliverables/')) markSelfWrite(relative.replace(/\.md$/, ''));
  }, [markSelfWrite, rootPath]);
  const observeTool = useCallback((event: Extract<TalkEvent, { kind: 'tool' }>) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null && rootPath) workRuns.observeTurnTool(turnId, event, rootPath);
    if (turnId !== null && event.toolKind === 'edit') markOwnDeliverable(event.locations?.[0]?.path ?? null);
  }, [markOwnDeliverable, owner, rootPath]);
  const isOutsidePlace = useCallback((request: OrganizationTurnWrite) =>
    rootPath !== null && isOutsideDeliverables(request, rootPath, workRuns.activeTurn(folder)?.rewrites ?? null), [folder, rootPath]);

  // The text decides: none while a place holds the copy, and the press then shows that place.
  const copy = async (deliverable: Deliverable) => {
    const text = deliverableMarkdown(deliverable);
    if (text === null) {
      showFirstHeld(deliverable);
      return;
    }
    if (!(await copyText(text))) return;
    // The first copy of a customer document in this app session says, once, what a mark is not.
    if (isForCustomer(deliverable.type) && takeCopyWarning()) {
      toast.show(t('deliverables.readBeforeSend'), 'info');
      return;
    }
    toast.show(t('copied'), 'info');
  };
  const showFirstHeld = (deliverable: Deliverable) => {
    const [first] = placesHoldingCopy(deliverable);
    if (!first) return;
    let place: HTMLElement | null;
    if (first.at === 'line') {
      const address = { section: first.section, line: first.line };
      setPressed({ path: deliverable.path, address });
      place = document.querySelector<HTMLElement>(`:is([data-testid="deliverable-line"], [data-testid="deliverable-line-plain"])[data-line="${lineKey(address)}"]`);
    } else {
      place = document.getElementById(first.at === 'title' ? 'deliverable-title' : `deliverable-section-${first.section}`);
    }
    place?.scrollIntoView?.({ block: 'center' });
    place?.focus({ preventScroll: true });
  };

  const lineEvidence = (line: DeliverableLine) => (
    <DeliverableLinePanel line={line} placeLabel={placeLabel} claimsBehind={claimsBehind} rootPath={rootPath} onClose={() => setPressed(null)} />
  );
  // The evidence a press opened is brought into view where it stands: under the line or beside it.
  const pressedKey = pressed ? `${pressed.path}#${lineKey(pressed.address)}` : null;
  useEffect(() => {
    if (!pressedKey) return;
    const shown = [...document.querySelectorAll<HTMLElement>('[data-testid="deliverable-line-panel"]')].find((panel) => panel.offsetParent !== null);
    // Optional call: jsdom has no scroller.
    shown?.scrollIntoView?.({ block: 'nearest' });
  }, [pressedKey]);
  const documentActions = (deliverable: Deliverable) => {
    const held = placesHoldingCopy(deliverable);
    const fixable = deliverable.problem ? 0 : linesOf(deliverable).filter(isMarkedForFixing).length;
    return (
      <>
        {deliverable.problem ? null : (
          <span className="flex min-w-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              data-testid="deliverable-copy"
              aria-disabled={held.length > 0 || undefined}
              aria-describedby={held.length > 0 ? 'deliverable-copy-held' : undefined}
              // Held, the button still answers: it takes the person to the first place that holds it.
              onClick={() => void copy(deliverable)}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-55 aria-disabled:shadow-none"
            >
              {t('deliverables.copy')}
            </Button>
            {held.length > 0 ? (
              <span id="deliverable-copy-held" data-testid="deliverable-copy-held" className="min-w-0 text-label leading-label text-[color:var(--color-text-tertiary)]">
                {t('deliverables.copyHeld', { count: held.length })}
              </span>
            ) : null}
          </span>
        )}
        {deliverable.problem ? (
          <Button
            variant="outline"
            size="sm"
            data-testid="deliverable-fix-shape"
            disabled={blockedReason !== null}
            aria-describedby={blockedReason ? 'deliverable-fix-blocked' : undefined}
            onClick={() => startFixShape(deliverable)}
          >
            {t('deliverables.fixShape')}
          </Button>
        ) : null}
        {fixable > 0 ? (
          <Button
            variant="outline"
            size="sm"
            data-testid="deliverable-fix"
            disabled={blockedReason !== null}
            aria-describedby={blockedReason ? 'deliverable-fix-blocked' : undefined}
            onClick={() => startFix(deliverable)}
          >
            {t('deliverables.fix')}
          </Button>
        ) : null}
        {blockedReason && (deliverable.problem || fixable > 0) ? (
          <span id="deliverable-fix-blocked" data-testid="deliverable-fix-blocked" className="min-w-0 self-center text-label leading-label text-[color:var(--color-text-tertiary)]">
            {blockedReason}
          </span>
        ) : null}
        {rootPath ? (
          <button
            type="button"
            data-testid="deliverable-reveal"
            onClick={() => void revealTauriVaultFile(rootPath, deliverable.path).catch((error: unknown) => toast.show(revealFailure(error), 'error'))}
            className={controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong' })}
          >
            {t('reveal', { fileManager: fileManager() })}
          </button>
        ) : null}
      </>
    );
  };

  const dockCoversPage = useViewportBelow(1280) && dockReady && agent.open;
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const state = vaultLoading
    ? 'loading'
    : mode === 'no-folder'
      ? 'no-folder'
      : !organizationFolder
        ? 'codebase'
        : failed
          ? 'failed'
          : overview === null
            ? 'reading'
            : overview.documents.length === 0 ? 'nothing' : 'rows';
  const hasRows = state === 'rows';
  const writingHere = writing && writing.rootPath === rootPath ? { path: writing.path, kind: writing.kind } : null;

  return (
    <div ref={pageScroll} className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        inert={dockCoversPage}
        data-testid="deliverables"
        data-deliverables-state={state}
        data-deliverables-selected={hasRows ? (selection.kind === 'report' ? 'report' : selection.path) : undefined}
        className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar
          title={t('deliverables.title')}
          door={dockReady ? <OrganizationConversationDoor screen="deliverables" agent={agent} onClose={closeDock} /> : null}
          actions={hasRows ? (
            agentMissing ? (
              // Who writes is missing, so the press that would write becomes the way to connect it.
              <Link {...AGENTS_CHAT_ADDRESS} data-testid="deliverables-agent-setup" className={cn(buttonVariants({ size: 'sm' }), HEADER_CONTROL)}>
                <Plug size={ICON_SIZE.sm} aria-hidden />
                {t('start.connect')}
              </Link>
            ) : <WriteKindMenu blockedReason={blockedReason} onWrite={startWrite} />
          ) : null}
        />
        <div className={cn(PAGE_FRAME, !hasRows && PAGE_STAGE_FILL)}>
          {state === 'loading' || state === 'reading' ? (
            <WaitStage
              mark="reading"
              delayed
              data-testid="deliverables-loading"
              className={PAGE_WAIT_LIFT}
              title={vault.handle?.name ? tSwitch('openingNamed', { name: vault.handle.name }) : tSwitch('openingUnnamed')}
            />
          ) : state === 'no-folder' ? (
            <FeatureStage
              data-testid="deliverables-no-folder"
              art={() => <DeliverablesArtwork />}
              title={t('deliverables.noFolder')}
              action={<OpenVaultCta testId="deliverables-open-vault" />}
            />
          ) : state === 'failed' ? (
            <WaitStage
              title={t('readFailed')}
              data-testid="deliverables-failed"
              className={PAGE_WAIT_LIFT}
              action={(
                <Button type="button" variant="outline" className="mt-5" onClick={() => void readNow()} data-testid="deliverables-read-again">
                  {t('readAgain')}
                </Button>
              )}
            />
          ) : state === 'nothing' ? (
            <StartStage
              testId="deliverables-nothing"
              art={() => <DeliverablesArtwork />}
              title={t('deliverables.nothingTitle')}
              rootPath={rootPath}
              agentMissing={agent.route === 'unavailable'}
              kind="unit"
            />
          ) : hasRows ? (
            <div className="@container/deliverables flex min-w-0 flex-col gap-4">
              {overview ? <UnreadFilesNote problems={overview.problems} /> : null}
              {agentConnecting && !running && listRead.state === 'read' ? (
                <p data-testid="deliverables-connecting" role="status" className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
                  <Plug size={ICON_SIZE.sm} aria-hidden />
                  {blockedReason}
                </p>
              ) : null}
              <div className="grid min-w-0 gap-6 @[48rem]/deliverables:grid-cols-[minmax(15rem,19rem)_minmax(0,1fr)]">
                <nav aria-label={t('deliverables.title')} className="min-w-0 @[48rem]/deliverables:sticky @[48rem]/deliverables:top-19 @[48rem]/deliverables:self-start">
                  <DeliverableList
                    items={items}
                    documents={documents}
                    selection={selection}
                    onSelect={select}
                    writing={writingHere}
                    writeBlocked={blockedReason}
                    onWrite={startWrite}
                    today={today}
                    listRead={listRead}
                    onReadAgain={() => void deliverables.readNow()}
                  />
                </nav>
                <div className="min-w-0">
                  {selection.kind === 'report' ? (
                    <OrganizationReport
                      report={shownReport}
                      failed={reportFailed}
                      readNow={readReportNow}
                      relationLabel={relationLabel}
                      answerLabel={answerLabel}
                      onOpenLine={openReportLine}
                      rootPath={rootPath}
                    />
                  ) : selected ? (
                    <div className={cn('grid min-w-0 gap-8', pressedLine && '@[64rem]/deliverables:grid-cols-[minmax(0,1fr)_20rem]')}>
                      {selected.problem ? (
                        <DeliverableProblem deliverable={selected} actions={documentActions(selected)} />
                      ) : (
                        <DeliverableDocument
                          deliverable={selected}
                          selectedLine={pressedLine && pressed ? pressed.address : null}
                          onSelectLine={(address) => setPressed({ path: selected.path, address })}
                          actions={documentActions(selected)}
                          evidence={pressedLine ? lineEvidence(pressedLine) : null}
                        />
                      )}
                      {pressedLine ? (
                        // Beside the document only where the slot has room; narrower, it stands under the pressed line.
                        <div data-testid="deliverable-evidence-side" className="hidden min-w-0 @[64rem]/deliverables:sticky @[64rem]/deliverables:top-19 @[64rem]/deliverables:block @[64rem]/deliverables:max-h-[calc(100dvh-6rem-var(--app-status-bar-height,0px))] @[64rem]/deliverables:self-start @[64rem]/deliverables:overflow-y-auto @[64rem]/deliverables:border-l @[64rem]/deliverables:border-[color:var(--color-divider)] @[64rem]/deliverables:pl-6">
                          {lineEvidence(pressedLine)}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <WaitStage mark="reading" delayed data-testid="deliverable-loading" className={PAGE_WAIT_LIFT} title={t('deliverables.title')} />
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </main>
      {dockReady && agent.runtime && rootPath ? (
        <OrganizationAgentDock
          askDoor={DESTINATION_ADDRESS.deliverables}
          label={t('deliverables.title')}
          open={agent.open}
          runtime={agent.runtime}
          runtimes={agent.runtimes}
          onRuntimeChange={agent.setRuntimeId}
          vaultRoot={rootPath}
          mcpServers={agent.mcpServers}
          openingRequest={agent.openingRequest}
          sentSources={[]}
          turnSilenceLimitMs={running ? ORGANIZATION_TURN_SILENCE_MS : undefined}
          onClose={closeDock}
          isOutsidePlace={isOutsidePlace}
          onTurnStarted={handleTurnStarted}
          onOpeningRequestUnsent={giveBackRequest}
          onTurnWorkChange={observeWork}
          onTerminalToolObservation={observeTool}
          chatWidth={chatWidth}
        />
      ) : null}
    </div>
  );
}
