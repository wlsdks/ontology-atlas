import { useId, useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import type { HarnessReport } from '@/entities/agent-files';
import type { ScopePushTimes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';
import { hostPlatform } from '@/shared/lib/desktop-shell/shared-keyring';
import { useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { Button, CloseButton, Dialog, DialogBody, EmptyState } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { alsoInCi } from '../../model/checks-path/also-in-ci';
import { buildChecksPath } from '../../model/checks-path/build-checks-path';
import { checksPathInput } from '../../model/checks-path/checks-path-input';
import type { JobRow, PathStageId } from '../../model/checks-path/checks-path-types';
import { missedKinds } from '../../model/checks-path/repeated-fixes-kinds';
import { pushTimesState, withPushRecord } from '../../model/checks-path/push-times';
import { moveInPane } from '../HarnessItemList';
import { HARNESS_ROWS, HarnessInspector, HarnessListPane, HarnessPanes } from '../harness-panes';
import { askJobPrompt, askPushPrompt, askRecordPrompt } from './checks-ask-prompt';
import { ChecksDetail } from './ChecksDetail';
import { ChecksPushTimes } from './ChecksPushTimes';
import { ChecksPathBand, STAGE_PANEL_ID, stageTabId } from './ChecksPathBand';
import { ChecksStageList } from './ChecksStageList';
import { MissedKindDetail } from './MissedKindDetail';
import { kindKey, MissedKinds } from './MissedKinds';
import { MissedPress, type MissedPlace } from './MissedPress';
import { drawnRows } from './stage-rows';

type Say = (key: string, values?: Record<string, string | number>) => string;

const DETAIL_HEADING_ID = 'checks-detail-title';
/** A row of a stage list, or of the Edit stage's shared hook list. */
const ROW_SELECTOR = '[data-option-key]';

/**
 * Arrows, Home and End move among a stage's rows: docked, the row they reach is selected and the
 * inspector shows it; under 1040 the rows are buttons that open a dialog. O(rows).
 */
function moveAmongRows(event: KeyboardEvent<HTMLElement>, onMove: (key: string) => void) {
  const target = event.target as HTMLElement;
  if (!target.matches(ROW_SELECTOR)) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ROW_SELECTOR)].filter((row) => !row.closest('[inert]'));
  const index = rows.indexOf(target);
  const last = rows.length - 1;
  const next =
    event.key === 'ArrowDown' ? Math.min(index + 1, last)
    : event.key === 'ArrowUp' ? Math.max(index - 1, 0)
    : event.key === 'Home' ? 0
    : event.key === 'End' ? last
    : null;
  if (next === null || index < 0) return;
  event.preventDefault();
  const row = rows[next];
  if (!row?.dataset.optionKey) return;
  onMove(row.dataset.optionKey);
  row.focus();
}
/** The heading id the shared hook details give their title. */
const EDIT_DETAIL_HEADING_ID = 'harness-item-detail-title';

/** Edit's list and detail come from the hook list the other tabs share. */
export interface EditStage {
  list: ReactNode;
  detail: ReactNode;
  count: number;
  empty: boolean;
  /** Moves the hook list's selection, which the shared list keeps. */
  onMove: (key: string) => void;
}

/** The width from which the detail stands in the docked inspector instead of a dialog (`HarnessPanes`). */
const DOCKED_QUERY = '(min-width: 1040px)';

/**
 * Harness › Checks as the path one change takes: the five stages on a band and the selected stage's
 * contents in the list pane, and the selected row's detail in the docked inspector; under 1040 a
 * click, Enter or Space opens it in a dialog instead. The path is built here, only while Checks is
 * drawn, from texts the scan already read.
 */
export function ChecksPathView({
  report,
  header,
  prelude = null,
  notices,
  titleId,
  edit,
  everyTool,
  stage,
  onStage,
  onAskAgent,
  pushTimesRead,
  missedPlace = null,
  scrollKey = null,
  listSeat = null,
  say,
}: {
  report: HarnessReport;
  header: ReactNode;
  prelude?: ReactNode;
  notices: ReactNode;
  titleId: string;
  edit: EditStage;
  /** The tool filter is on: every stage it does not narrow says so. */
  everyTool: boolean;
  /** The stage a person chose; null keeps the path's own first choice. */
  stage: PathStageId | null;
  onStage: (id: PathStageId) => void;
  onAskAgent: ((prompt: string) => void) | null;
  /** The push-times record the settings read carried; absent draws no Push times. */
  pushTimesRead?: ScopePushTimes | null;
  /** Where a look for what the checks missed would read and write; null offers none. */
  missedPlace?: MissedPlace | null;
  /** Names the list pane's place while the person is on another screen; null keeps none. */
  scrollKey?: string | null;
  /** In the title bar: where the press that brings the list stands on a narrow page. */
  listSeat?: HTMLElement | null;
  say: Say;
}) {
  const input = useMemo(() => checksPathInput(report, { editCount: edit.count, platform: hostPlatform() }), [report, edit.count]);
  const pushTimes = useMemo(() => pushTimesState(pushTimesRead), [pushTimesRead]);
  const recorded = pushTimes.state === 'read' || pushTimes.state === 'unreadable';
  const path = useMemo(() => withPushRecord(buildChecksPath(input), recorded), [input, recorded]);
  const { host } = input;
  const names = path.checkNames;
  const selected = stage ?? path.initialStage;
  const current = path.stages.find((entry) => entry.id === selected)!;
  const [chosenRow, setChosenRow] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const { hostRef, capture } = useSwapHeight(selected);
  const docked = useMediaQuery(DOCKED_QUERY);
  const ciMarks = useMemo(() => alsoInCi(path), [path]);

  const rows = drawnRows(current);
  const missedDocs = missedPlace?.docs;
  const kinds = useMemo(() => missedKinds(missedDocs ?? []), [missedDocs]);
  const drawnKinds = selected === 'merged' ? kinds : [];
  const chosen = rows.find((entry) => entry.id === chosenRow) ?? null;
  const kind = chosen ? null : (drawnKinds.find((entry) => kindKey(entry) === chosenRow) ?? drawnKinds[0] ?? null);
  const row = chosen ?? (kind ? null : (rows[0] ?? null));
  const focusId = kind ? kindKey(kind) : (row?.id ?? null);
  const selectStage = (id: PathStageId) => {
    if (id === selected) return;
    capture();
    setChosenRow(null);
    onStage(id);
  };
  const nothing = path.stages.every((entry) => entry.empty);
  const folded = useFoldedList(selected === 'edit' || focusId !== null, HARNESS_ROWS);
  const listId = useId();

  const askPrompt = row?.kind === 'job' ? askJobPrompt(row as JobRow, say) : null;
  const pushPrompt = selected === 'push' ? askPushPrompt(path, say) : null;
  const pushAsk = pushPrompt !== null && onAskAgent !== null ? () => onAskAgent(pushPrompt) : null;
  const hookRow = path.stages.find((entry) => entry.id === 'push')?.groups.find((group) => group.id === 'hook')?.rows[0];
  const hookPath = hookRow?.kind === 'hook' ? hookRow.path : null;
  const askRecord = onAskAgent !== null ? () => onAskAgent(askRecordPrompt(hookPath, say)) : null;
  /*
   * A row's own click picks it (the stage list's or the shared hook list's select callback); this
   * opens its detail. Focus moves to the row first, so the dialog returns it there on close.
   */
  const openDetail = (event: MouseEvent<HTMLElement>) => {
    if (docked) return;
    const option = (event.target as HTMLElement).closest<HTMLElement>(ROW_SELECTOR);
    if (!option || !event.currentTarget.contains(option)) return;
    option.focus();
    setDetailOpen(true);
  };
  const moveRow = (event: KeyboardEvent<HTMLElement>) => {
    if (selected === 'edit') moveInPane(event, edit.onMove);
    else moveAmongRows(event, setChosenRow);
  };
  const close = docked ? null : <CloseButton label={say('close')} onClick={() => setDetailOpen(false)} className="-mt-1 shrink-0" />;
  /* Docked, Push's Ask stands in the inspector's foot beside the row's own actions. */
  const pushAskButton =
    pushAsk !== null ? (
      <Button variant="outline" size="sm" data-testid="checks-stage-ask" onClick={pushAsk} className="text-[color:var(--color-text-primary)]">
        <AtlasIcon name="agents" size={ICON_SIZE.md} />
        {say('checks.path.askPush')}
      </Button>
    ) : null;
  const askInFoot = docked && row !== null && selected !== 'edit';

  const detail =
    selected === 'edit' ? (
      docked ? (
        edit.detail
      ) : (
        <div className="flex items-start gap-3 py-2 pr-4.5">
          <div className="min-w-0 flex-1 @container/guide-detail">{edit.detail}</div>
          {close}
        </div>
      )
    ) : kind && missedPlace ? (
      <MissedKindDetail kind={kind} place={missedPlace} headingId={DETAIL_HEADING_ID} close={close} say={say} />
    ) : row ? (
      <ChecksDetail
        key={row.id}
        row={row}
        stage={current}
        host={host}
        checkNames={names}
        headingId={DETAIL_HEADING_ID}
        askPrompt={askPrompt}
        onAskAgent={onAskAgent}
        close={close}
        ciAnswer={selected === 'push' ? (ciMarks.get(row.id) ?? null) : null}
        stageAction={askInFoot ? pushAskButton : null}
        say={say}
      />
    ) : (
      <p id={DETAIL_HEADING_ID} className="px-6 py-4 text-label text-[color:var(--color-text-quaternary)]">
        {current.zone === 'ci' && !path.hasCi ? say('checks.path.noCi') : say('checks.path.none')}
      </p>
    );

  const list = nothing ? (
    <EmptyState title={say('checks.empty.title')} description={say('checks.empty.body')} />
  ) : (
    <div
      ref={hostRef}
      role="tabpanel"
      id={STAGE_PANEL_ID}
      aria-labelledby={stageTabId(selected)}
      data-testid="harness-items"
      onClick={openDetail}
      onKeyDown={moveRow}
      className="mt-1 min-w-0 overflow-hidden"
    >
      <div key={selected} className="motion-swap-in">
        <ChecksStageList
          stage={current}
          focusId={focusId}
          onSelect={setChosenRow}
          edit={edit}
          everyTool={everyTool}
          hasCi={path.hasCi}
          programs={path.programs}
          onAskPush={askInFoot ? null : pushAsk}
          pushTimes={selected === 'push' ? <ChecksPushTimes state={pushTimes} hookPath={hookPath} onAskRecord={askRecord} say={say} /> : null}
          missed={
            selected !== 'merged' || !missedPlace ? null
            : kinds.length > 0 ? <MissedKinds kinds={kinds} place={missedPlace} focusId={focusId} docked={docked} onSelect={setChosenRow} say={say} />
            : <MissedPress place={missedPlace} say={say} />
          }
          docked={docked}
          ciMarks={selected === 'push' ? ciMarks : null}
          say={say}
        />
      </div>
    </div>
  );

  return (
    <section
      data-testid="harness-section"
      data-harness-section="checks"
      data-checks-stage-selected={selected}
      aria-labelledby={titleId}
      className="flex min-h-0 flex-1 flex-col [:lang(ja)_&]:break-keep [:lang(ko)_&]:break-keep"
    >
      {listSeat && docked && !nothing ? createPortal(<PageListButton list={folded} controls={listId} name="hooks" count={current.count} />, listSeat) : null}
      <HarnessPanes columns={nothing || !docked ? 'single' : 'inspector'} list={folded}>
        <HarnessListPane id={listId} scrollKey={scrollKey}>
          {prelude}
          {header}
          {notices}
          <ChecksPathBand stages={path.stages} missedCount={nothing ? 0 : kinds.length} selected={selected} onSelect={selectStage} say={say} />
          {list}
        </HarnessListPane>
        {docked && !nothing ? (
          <HarnessInspector
            aria-labelledby={selected === 'edit' ? EDIT_DETAIL_HEADING_ID : DETAIL_HEADING_ID}
            data-testid="checks-inspector"
            className="group/detail @container/guide-detail"
          >
            {detail}
          </HarnessInspector>
        ) : null}
      </HarnessPanes>
      {docked || nothing ? null : (
        <Dialog
          // A chosen page that has gone must not leave another's press under the pointer.
          open={detailOpen && (chosenRow === null || chosenRow === focusId)}
          onClose={() => setDetailOpen(false)}
          size="md"
          labelledBy={selected === 'edit' ? EDIT_DETAIL_HEADING_ID : DETAIL_HEADING_ID}
          testId="checks-detail-dialog"
          className="flex max-h-[calc(100dvh-var(--chrome-inset)*2)] flex-col overflow-hidden p-0"
        >
          <DialogBody className="group/detail">{detail}</DialogBody>
        </Dialog>
      )}
    </section>
  );
}
