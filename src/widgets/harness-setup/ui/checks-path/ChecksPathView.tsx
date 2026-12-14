import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';

import type { HarnessReport } from '@/entities/agent-files';
import { hostPlatform } from '@/shared/lib/desktop-shell/shared-keyring';
import { cn } from '@/shared/lib/cn';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { EmptyState } from '@/shared/ui';

import { buildChecksPath } from '../../model/checks-path/build-checks-path';
import { checkNames, readCheckPrograms } from '../../model/checks-path/check-programs-file';
import { checksPathInput } from '../../model/checks-path/checks-path-input';
import type { JobRow, PathStageId } from '../../model/checks-path/checks-path-types';
import { moveInPane } from '../HarnessItemList';
import { askJobPrompt, askPushPrompt } from './checks-ask-prompt';
import { ChecksDetail } from './ChecksDetail';
import { ChecksPathBand, STAGE_PANEL_ID, stageTabId } from './ChecksPathBand';
import { ChecksStageList } from './ChecksStageList';
import { drawnRows } from './stage-rows';

type Say = (key: string, values?: Record<string, string | number>) => string;

const DETAIL_HEADING_ID = 'checks-detail-title';
/** The heading id the shared hook details give their title. */
const EDIT_DETAIL_HEADING_ID = 'harness-item-detail-title';
const PANEL = 'rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]';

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
 * contents on the left and its selected row's detail on the right. The path is built here, only
 * while Checks is drawn, from texts the scan already read.
 */
export function ChecksPathView({
  report,
  header,
  notices,
  titleId,
  columnsClassName,
  edit,
  everyTool,
  stage,
  onStage,
  onAskAgent,
  say,
}: {
  report: HarnessReport;
  header: ReactNode;
  notices: ReactNode;
  titleId: string;
  columnsClassName: string;
  edit: EditStage;
  /** The tool filter is on: every stage it does not narrow says so. */
  everyTool: boolean;
  /** The stage a person chose; null keeps the path's own first choice. */
  stage: PathStageId | null;
  onStage: (id: PathStageId) => void;
  onAskAgent: ((prompt: string) => void) | null;
  say: Say;
}) {
  const path = useMemo(() => buildChecksPath(checksPathInput(report, { editCount: edit.count, platform: hostPlatform() })), [report, edit.count]);
  const names = useMemo(() => checkNames(readCheckPrograms(report.checkProgramsFile)), [report.checkProgramsFile]);
  const host = useMemo(() => checksPathInput(report, { editCount: 0, platform: hostPlatform() }).host, [report]);
  const selected = stage ?? path.initialStage;
  const current = path.stages.find((entry) => entry.id === selected)!;
  const [chosenRow, setChosenRow] = useState<string | null>(null);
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

  const askPrompt =
    row?.kind === 'hook' && row.name === 'pre-push' ? askPushPrompt(path, say)
    : row?.kind === 'job' ? askJobPrompt(row as JobRow, say)
    : null;

  const detail =
    selected === 'edit' ? (
      <div className="px-4.5 py-4">{edit.detail}</div>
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
        <div className={cn(columnsClassName, 'mt-1')}>
          <div
            ref={hostRef}
            role="tabpanel"
            id={STAGE_PANEL_ID}
            aria-labelledby={stageTabId(selected)}
            data-testid="harness-items"
            onKeyDown={(event: KeyboardEvent<HTMLElement>) => moveInPane(event, selected === 'edit' ? edit.onMove : setChosenRow)}
            className="min-w-0 overflow-hidden"
          >
            <div key={selected} className="motion-swap-in">
              <ChecksStageList
                stage={current}
                selectedId={row?.id ?? null}
                onSelect={setChosenRow}
                edit={edit}
                everyTool={everyTool}
                hasCi={path.hasCi}
                programs={path.programs}
                say={say}
              />
            </div>
          </div>
          <aside
            aria-labelledby={selected === 'edit' ? EDIT_DETAIL_HEADING_ID : DETAIL_HEADING_ID}
            data-testid="harness-detail-pane"
            className={cn(PANEL, 'group/detail min-w-0 overflow-hidden @container/guide-detail')}
          >
            <div key={`${selected}:${row?.id ?? ''}`} className="motion-swap-in">
              {detail}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
