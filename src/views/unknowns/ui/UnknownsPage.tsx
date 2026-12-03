import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import type { AcpEvent, AcpTurnCompletion, AcpTurnStart } from '@/features/acp-session';
import { useDataSourceMode, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import {
  isSettleTurn,
  isTurnActive,
  useTurnStage,
  useWorkRunSnapshot,
  workRuns,
  type TurnToolEvent,
  type TurnWorkReport,
} from '@/features/work-run';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { cn } from '@/shared/lib/cn';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { Button, FeatureStage, PageHeaderBar, useToast, WaitStage } from '@/shared/ui';
import { PAGE_FRAME, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import { useChatWidth } from '@/widgets/acp-chat-panel';

import { buildAnswerRequest } from '../lib/answer-request';
import { buildSettleRequest } from '../lib/settle-request';
import { conceptLabels, labelOf } from '../model/concept-labels';
import { questionsChecklist } from '../model/questions-checklist';
import { settleBatch } from '../model/settle-batch';
import { turnDifference, type TurnDifference } from '../model/turn-difference';
import { arrivalFigure, figureCounts, figureGroups, unknownKey, type UnknownFigure } from '../model/unknown-figures';
import { useRecordedUnknowns } from '../model/use-recorded-unknowns';
import { useUnknownsAgent } from '../model/use-unknowns-agent';
import { UnknownDetail } from './UnknownDetail';
import { UnknownsAgentDock } from './UnknownsAgentDock';
import { UnknownsBand } from './UnknownsBand';
import { UnknownsList } from './UnknownsList';

const FIGURE_LABEL = { unread: 'figureUnread', needsRun: 'figureNeedsRun', forYou: 'figureForYou' } as const;

/** The destination's mark on the open-a-folder and empty stages. */
function UnknownsArtwork() {
  return (
    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
      <CircleHelp size={96} strokeWidth={1.25} aria-hidden />
    </div>
  );
}

/** Today in the person's own calendar, as the requests write it. */
function todayStamp(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function turnToolEvents(completion: AcpTurnCompletion): TurnToolEvent[] {
  const tools: TurnToolEvent[] = [];
  for (const event of completion.events) {
    if (event.kind === 'tool') tools.push({ id: event.id, toolKind: event.toolKind, status: event.status, title: event.title, rawInput: event.rawInput });
  }
  return tools;
}

/** What the folder's concept documents record as unknown, and the agent turns that settle it. */
export function UnknownsPage() {
  const t = useTranslations('unknowns');
  const tSwitch = useTranslations('vaultSwitch');
  const tChat = useTranslations('acpChat');
  const tConnect = useTranslations('agentConnect');
  const locale = useLocale();
  const toast = useToast();
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const folder = useVaultSessionIdentityScope();
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const { answer, failed, readNow } = useRecordedUnknowns(mode === 'local' ? rootPath : null, vault.manifest);
  const rows = useMemo(() => answer?.rows ?? [], [answer]);
  const labels = useMemo(() => conceptLabels(vault.manifest?.docs ?? [], locale), [vault.manifest, locale]);
  const counts = useMemo(() => figureCounts(rows), [rows]);

  // The figure follows the arrival rule until the person picks one, per folder.
  const [picked, setPicked] = useState<{ rootPath: string | null; figure: UnknownFigure } | null>(null);
  const figure = picked && picked.rootPath === rootPath ? picked.figure : arrivalFigure(rows);
  const groups = useMemo(() => figureGroups(rows, figure), [rows, figure]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const shownKeys = useMemo(() => groups.flatMap((group) => group.rows.map(unknownKey)), [groups]);
  const currentKey = selectedKey !== null && shownKeys.includes(selectedKey) ? selectedKey : shownKeys[0] ?? null;
  const selected = useMemo(() => rows.find((row) => unknownKey(row) === currentKey) ?? null, [rows, currentKey]);
  const batch = useMemo(() => settleBatch(rows, selected?.state === 'unread' ? selected.slug : null), [rows, selected]);

  const agent = useUnknownsAgent(rootPath);
  const chatWidth = useChatWidth();
  const owner = `unknowns:${rootPath ?? ''}:${agent.runtime?.id ?? ''}`;
  useTurnStage(owner, agent.open);
  const snapshot = useWorkRunSnapshot();
  const settleRunning = useMemo(() => {
    for (const entry of snapshot.runs.values()) {
      if (entry.kind === 'turn' && entry.run.folder === folder && isSettleTurn(entry.run) && isTurnActive(entry.run)) return true;
    }
    return false;
  }, [folder, snapshot]);
  const [turnRunning, setTurnRunning] = useState(false);
  const running = turnRunning || settleRunning;

  // A settle turn's card opens this screen; its conversation stands in the dock.
  const { setOpen: setDockOpen } = agent;
  useEffect(() => {
    const door = snapshot.turnDoor;
    const entry = door ? snapshot.runs.get(`turn:${door.turnId}`) : null;
    if (!door || entry?.kind !== 'turn' || !isSettleTurn(entry.run) || entry.run.folder !== folder) return;
    workRuns.takeTurnDoor(door.turnId);
    setDockOpen(true);
  }, [folder, setDockOpen, snapshot]);

  const [difference, setDifference] = useState<{ rootPath: string | null; value: TurnDifference } | null>(null);
  const shownDifference = difference && difference.rootPath === rootPath ? difference.value : null;
  const [sentKeys, setSentKeys] = useState<readonly string[]>([]);
  const pendingRef = useRef<{ text: string; kind: 'settle' | 'answer'; sent: RecordedUnknown[] } | null>(null);
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const startSettle = () => {
    if (!rootPath || batch.length === 0 || blockedReason) return;
    const text = buildSettleRequest({ rows: batch, vaultRoot: rootPath, today: todayStamp(), locale });
    pendingRef.current = { text, kind: 'settle', sent: batch };
    setSentKeys(batch.map(unknownKey));
    agent.start('settle', text);
  };
  const startAnswer = (row: RecordedUnknown, typed: string) => {
    if (!rootPath || blockedReason) return;
    const text = buildAnswerRequest({ slug: row.slug, question: row.statement, answer: typed, today: todayStamp(), vaultRoot: rootPath, locale });
    pendingRef.current = { text, kind: 'answer', sent: [] };
    setSentKeys([unknownKey(row)]);
    agent.start('answer', text);
  };

  const handleTurnStarted = useCallback((start: AcpTurnStart) => {
    const pending = pendingRef.current?.text === start.text ? pendingRef.current : null;
    pendingRef.current = null;
    const before = rowsRef.current;
    const turnRootPath = start.vaultRoot;
    setTurnRunning(true);
    setDifference(null);
    const turnId = pending?.kind === 'settle' && turnRootPath
      ? workRuns.beginTurn({
          folder,
          folderName: vault.handle?.name ?? '',
          owner,
          runtimeId: start.runtimeId,
          agent: agent.runtime?.label ?? '',
          door: 'settle',
          request: '',
          startedAt: Date.now(),
        })
      : null;
    return async (completion: AcpTurnCompletion) => {
      if (turnId !== null && turnRootPath) {
        workRuns.finishTurn(turnId, { outcome: completion.outcome, events: turnToolEvents(completion), vaultRoot: turnRootPath }, Date.now());
      }
      setTurnRunning(false);
      const after = await readNow();
      if (pending?.kind === 'settle' && after) {
        setDifference({ rootPath: turnRootPath, value: turnDifference(pending.sent, before, after.rows) });
      }
    };
  }, [agent.runtime?.label, folder, owner, readNow, vault.handle?.name]);

  const observeWork = useCallback((work: TurnWorkReport | null) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null) workRuns.observeTurnWork(turnId, work, Date.now());
  }, [owner]);
  const observeTool = useCallback((event: Extract<AcpEvent, { kind: 'tool' }>) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null && rootPath) workRuns.observeTurnTool(turnId, event, rootPath);
  }, [owner, rootPath]);

  const copyQuestions = async () => {
    const text = questionsChecklist(rows, (slug) => labelOf(labels, slug).title, t('raised'));
    if (await copyText(text)) toast.show(tChat('codeCopied'), 'info');
  };

  const dockReady = agent.route === 'agent' && Boolean(agent.runtime && rootPath);
  const blockedReason = running ? t('turnRunning') : dockReady ? null : tConnect('title');
  const dockCoversPage = useViewportBelow(1280) && dockReady && agent.open;
  const knownSlugs = useMemo(() => new Set(labels.keys()), [labels]);

  // A folder switching for another: the first opening keeps the open-a-folder stage, its button busy.
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const state = vaultLoading
    ? 'loading'
    : mode === 'no-folder'
      ? 'no-folder'
      : failed
        ? 'failed'
        : answer === null
          ? 'reading'
          : rows.length === 0
            ? 'empty'
            : 'rows';
  const hasRows = state === 'rows';

  return (
    <div className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        inert={dockCoversPage}
        data-testid="unknowns"
        data-unknowns-state={state}
        data-unknowns-figure={hasRows ? figure : undefined}
        className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar
          frame="page"
          title={t('title')}
          actions={hasRows ? (
            <>
              <Button variant="outline" size="sm" data-testid="unknowns-copy-questions" disabled={counts.forYou === 0} onClick={() => void copyQuestions()} className="atlas-touch-floor">
                {t('copyQuestions')}
              </Button>
              <Button
                size="sm"
                data-testid="unknowns-settle"
                disabled={blockedReason !== null || batch.length === 0}
                aria-describedby={blockedReason ? 'unknowns-settle-blocked' : undefined}
                onClick={startSettle}
                className="atlas-touch-floor"
              >
                {t('settle')}
              </Button>
            </>
          ) : null}
        />
        <div className={cn(PAGE_FRAME, !hasRows && PAGE_STAGE_FILL)}>
          {state === 'loading' || state === 'reading' ? (
            <WaitStage
              mark="mascot"
              delayed
              data-testid="unknowns-loading"
              className={PAGE_WAIT_LIFT}
              title={vault.handle?.name ? tSwitch('openingNamed', { name: vault.handle.name }) : tSwitch('openingUnnamed')}
            />
          ) : state === 'no-folder' ? (
            <FeatureStage
              data-testid="unknowns-no-folder"
              art={() => <UnknownsArtwork />}
              title={t('lede')}
              action={<OpenVaultCta testId="unknowns-open-vault" className="atlas-touch-floor atlas-touch-floor-wide" />}
            />
          ) : state === 'failed' ? (
            <FeatureStage
              data-testid="unknowns-failed"
              art={() => <UnknownsArtwork />}
              title={t('readFailed')}
              action={(
                <Button size="sm" data-testid="unknowns-read-again" onClick={() => void readNow()} className="atlas-touch-floor">
                  {t('readAgain')}
                </Button>
              )}
            />
          ) : state === 'empty' ? (
            <>
              <p className={`max-w-prose ${PAGE_LEDE}`}>{t('lede')}</p>
              <FeatureStage
                data-testid="unknowns-empty"
                art={() => <UnknownsArtwork />}
                title={t('empty')}
                body={t('emptyWhy')}
              />
            </>
          ) : (
            <div className="@container/unknowns flex min-w-0 flex-col gap-6">
              <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2">
                <p className={`max-w-prose ${PAGE_LEDE}`}>{t('lede')}</p>
                <div data-testid="unknowns-settle-note" className="flex max-w-[28rem] flex-col gap-1 text-label text-[color:var(--color-text-tertiary)]">
                  {blockedReason ? (
                    <p id="unknowns-settle-blocked">{blockedReason}</p>
                  ) : batch.length > 0 ? (
                    <p data-testid="unknowns-settle-scope">{t('settleScope', { count: batch.length })}</p>
                  ) : null}
                  <p>{t('transfer')}</p>
                </div>
              </div>
              <UnknownsBand counts={counts} selected={figure} onSelect={(next) => setPicked({ rootPath, figure: next })} running={running} />
              {shownDifference ? (
                <p data-testid="unknowns-after-turn" role="status" className="text-body text-[color:var(--color-text-secondary)]">
                  {t('afterTurn', { ...shownDifference })}
                </p>
              ) : null}
              {answer && answer.documentsUnreadable > 0 ? (
                <p data-testid="unknowns-unreadable" className="text-label text-[color:var(--color-text-tertiary)]">
                  {t('unreadable', { count: answer.documentsUnreadable })}
                </p>
              ) : null}
              <div className="grid min-w-0 gap-6 @[44rem]/unknowns:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
                <UnknownsList
                  groups={groups}
                  labels={labels}
                  label={t(FIGURE_LABEL[figure])}
                  selectedKey={currentKey}
                  onSelect={setSelectedKey}
                />
                <div className="min-w-0 @[44rem]/unknowns:sticky @[44rem]/unknowns:top-19 @[44rem]/unknowns:max-h-[calc(100dvh-6rem)] @[44rem]/unknowns:self-start @[44rem]/unknowns:overflow-y-auto">
                  {selected ? (
                    <UnknownDetail
                      row={selected}
                      labels={labels}
                      answerBlockedReason={blockedReason}
                      onAnswer={(typed) => startAnswer(selected, typed)}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
      {dockReady && agent.runtime && rootPath ? (
        <UnknownsAgentDock
          open={agent.open}
          runtime={agent.runtime}
          runtimes={agent.runtimes}
          onRuntimeChange={agent.setRuntimeId}
          vaultRoot={rootPath}
          mcpServers={agent.mcpServers}
          openingRequest={agent.openingRequest}
          batchKeys={sentKeys}
          knownSlugs={knownSlugs}
          onClose={() => agent.setOpen(false)}
          onTurnStarted={handleTurnStarted}
          onTurnWorkChange={observeWork}
          onTerminalToolObservation={observeTool}
          chatWidth={chatWidth}
        />
      ) : null}
    </div>
  );
}
