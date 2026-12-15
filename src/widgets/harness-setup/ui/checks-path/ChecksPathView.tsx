import { useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';

import type { HarnessReport } from '@/entities/agent-files';
import type { ScopePushTimes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';
import { hostPlatform } from '@/shared/lib/desktop-shell/shared-keyring';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { CloseButton, Dialog, DialogBody, EmptyState } from '@/shared/ui';

import { buildChecksPath } from '../../model/checks-path/build-checks-path';
import { checksPathInput } from '../../model/checks-path/checks-path-input';
import type { JobRow, PathStageId } from '../../model/checks-path/checks-path-types';
import { pushTimesState, withPushRecord } from '../../model/checks-path/push-times';
import { moveInPane } from '../HarnessItemList';
import { askJobPrompt, askPushPrompt, askRecordPrompt } from './checks-ask-prompt';
import { ChecksDetail } from './ChecksDetail';
import { ChecksPushTimes } from './ChecksPushTimes';
import { ChecksPathBand, STAGE_PANEL_ID, stageTabId } from './ChecksPathBand';
import { ChecksStageList } from './ChecksStageList';
import { drawnRows } from './stage-rows';

type Say = (key: string, values?: Record<string, string | number>) => string;

const DETAIL_HEADING_ID = 'checks-detail-title';
/** A row of a stage list, or of the Edit stage's shared hook list. */
const ROW_SELECTOR = '[data-option-key]';

/**
 * Arrows, Home and End move focus among a stage's rows, which are buttons that open a dialog, not
 * options: nothing is selected until a row is opened. O(rows).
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

/**
 * Harness › Checks as the path one change takes: the five stages on a band, the selected stage's
 * contents at full width below it, and a row's detail in a dialog that a click, Enter or Space opens. The path is built here, only
 * while Checks is drawn, from texts the scan already read.
 */
export function ChecksPathView({
  report,
  header,
  notices,
  titleId,
  edit,
  everyTool,
  stage,
  onStage,
  onAskAgent,
  pushTimesRead,
  say,
}: {
  report: HarnessReport;
  header: ReactNode;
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

  const rows = drawnRows(current);
  const row = rows.find((entry) => entry.id === chosenRow) ?? rows[0] ?? null;
  const selectStage = (id: PathStageId) => {
    if (id === selected) return;
    capture();
    setChosenRow(null);
    onStage(id);
  };
  const nothing = path.stages.every((entry) => entry.empty);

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
    const option = (event.target as HTMLElement).closest<HTMLElement>(ROW_SELECTOR);
    if (!option || !event.currentTarget.contains(option)) return;
    option.focus();
    setDetailOpen(true);
  };
  const moveRow = (event: KeyboardEvent<HTMLElement>) => {
    if (selected === 'edit') moveInPane(event, edit.onMove);
    else moveAmongRows(event, setChosenRow);
  };
  const close = <CloseButton label={say('close')} onClick={() => setDetailOpen(false)} className="-mt-1 shrink-0" />;

  const detail =
    selected === 'edit' ? (
      <div className="flex items-start gap-3 px-4.5 py-4">
        <div className="min-w-0 flex-1 @container/guide-detail">{edit.detail}</div>
        {close}
      </div>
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
        say={say}
      />
    ) : (
      <p id={DETAIL_HEADING_ID} className="px-4.5 py-4 text-label text-[color:var(--color-text-quaternary)]">
        {current.zone === 'ci' && !path.hasCi ? say('checks.path.noCi') : say('checks.path.none')}
      </p>
    );

  return (
    <section
      data-testid="harness-section"
      data-harness-section="checks"
      data-checks-stage-selected={selected}
      aria-labelledby={titleId}
      className="flex flex-col gap-5 [:lang(ja)_&]:break-keep [:lang(ko)_&]:break-keep"
    >
      {header}
      {notices}
      <ChecksPathBand stages={path.stages} selected={selected} onSelect={selectStage} say={say} />
      {nothing ? (
        <EmptyState title={say('checks.empty.title')} description={say('checks.empty.body')} />
      ) : (
        <>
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
                focusId={row?.id ?? null}
                onSelect={setChosenRow}
                edit={edit}
                everyTool={everyTool}
                hasCi={path.hasCi}
                programs={path.programs}
                onAskPush={pushAsk}
                pushTimes={selected === 'push' ? <ChecksPushTimes state={pushTimes} hookPath={hookPath} onAskRecord={askRecord} say={say} /> : null}
                say={say}
              />
            </div>
          </div>
          <Dialog
            open={detailOpen}
            onClose={() => setDetailOpen(false)}
            size="md"
            labelledBy={selected === 'edit' ? EDIT_DETAIL_HEADING_ID : DETAIL_HEADING_ID}
            testId="checks-detail-dialog"
            className="flex max-h-[calc(100dvh-var(--chrome-inset)*2)] flex-col overflow-hidden p-0"
          >
            <DialogBody className="group/detail">{detail}</DialogBody>
          </Dialog>
        </>
      )}
    </section>
  );
}
