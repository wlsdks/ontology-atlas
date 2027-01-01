import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';

import type { HarnessReport } from '@/entities/agent-files';
import type { ScopePushTimes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';
import { cn } from '@/shared/lib/cn';
import { hostPlatform } from '@/shared/lib/desktop-shell/shared-keyring';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { EmptyState } from '@/shared/ui';

import { alsoInCi } from '../../model/checks-path/also-in-ci';
import { buildChecksPath } from '../../model/checks-path/build-checks-path';
import { checksPathInput } from '../../model/checks-path/checks-path-input';
import type { ChecksPath, JobRow, PathStage, PathStageId } from '../../model/checks-path/checks-path-types';
import { PATH_STAGES } from '../../model/checks-path/path-definition';
import { pushTimesState, withPushRecord } from '../../model/checks-path/push-times';
import { missedKinds } from '../../model/checks-path/repeated-fixes-kinds';
import { HarnessListPane, HarnessPanes } from '../harness-panes';
import { askJobPrompt, askPushPrompt, askRecordPrompt } from './checks-ask-prompt';
import { ChecksPathBand, STAGE_PANEL_ID, stageTabId } from './ChecksPathBand';
import { ChecksPushTimes, hasPushTimes } from './ChecksPushTimes';
import { ChecksSection, EditSections, type RowSurroundings } from './ChecksStageList';
import type { EditStage } from './edit-stage';
import { kindKey, MissedKinds } from './MissedKinds';
import { MissedPress, type MissedPlace } from './MissedPress';
import type { RowControl } from './OpeningRow';
import { StageHead } from './StageHead';
import { pushHookOf, stageSections } from './stage-rows';

type Say = (key: string, values?: Record<string, string | number>) => string;

const ROW = '[data-option-key]';
const NOTE = 'text-pretty text-body text-[color:var(--color-text-tertiary)]';

/** Arrows, Home and End move among a stage's rows without opening one. O(rows). */
function moveAmongRows(event: KeyboardEvent<HTMLElement>, onMove: (key: string) => void) {
  const target = event.target as HTMLElement;
  if (!target.matches(ROW)) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ROW)].filter((row) => !row.closest('[inert]'));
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

/** What a stage does, in plain words; Pull request counts the jobs nothing here runs first. */
function happensWords(stage: PathStage, path: ChecksPath, say: Say): string {
  if (stage.zone === 'ci' && !path.hasCi) return say('checks.path.noCi');
  if (stage.id === 'pullRequest') return say('checks.path.stage.pullRequest.when', { count: stage.count, only: stage.onlyCiCount ?? 0 });
  return say(PATH_STAGES.find((entry) => entry.id === stage.id)!.whenKey);
}

/** A stage's two questions side by side, each with its own columns; alone, one takes the full width. */
function StageColumns({ wide, left, right }: { wide: 'left' | 'right'; left: ReactNode; right: ReactNode }) {
  if (left === null || right === null) return left ?? right;
  return (
    <div
      className={cn(
        'grid min-w-0 gap-x-14 gap-y-9',
        wide === 'left' ? '@min-[68.75rem]/page:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]' : '@min-[68.75rem]/page:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]',
      )}
    >
      {left}
      {right}
    </div>
  );
}

/**
 * Harness › Checks as the path one change takes: the five stages on a band, and under it what
 * happens at the selected one, a section for each question it answers. A row opens in place, one at
 * a time. The path is built here, only while Checks is drawn, from texts the scan already read.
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
  say,
}: {
  report: HarnessReport;
  /** The tab's title, which answers from the path. */
  header: (path: ChecksPath) => ReactNode;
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
  say: Say;
}) {
  const input = useMemo(() => checksPathInput(report, { editCount: edit.count, platform: hostPlatform() }), [report, edit.count]);
  const pushTimes = useMemo(() => pushTimesState(pushTimesRead), [pushTimesRead]);
  const recorded = pushTimes.state === 'read' || pushTimes.state === 'unreadable';
  const path = useMemo(() => withPushRecord(buildChecksPath(input), recorded), [input, recorded]);
  const ciMarks = useMemo(() => alsoInCi(path), [path]);
  const missedDocs = missedPlace?.docs;
  const kinds = useMemo(() => missedKinds(missedDocs ?? []), [missedDocs]);
  const selected = stage ?? path.initialStage;
  const current = path.stages.find((entry) => entry.id === selected)!;
  const definition = PATH_STAGES.find((entry) => entry.id === selected)!;
  const sections = useMemo(() => stageSections(current, ciMarks), [current, ciMarks]);

  const [openRow, setOpenRow] = useState<string | null>(null);
  const [focusRow, setFocusRow] = useState<string | null>(null);
  const { hostRef, capture } = useSwapHeight(selected);
  const headingId = useId();

  const isEdit = selected === 'edit';
  const isMerged = selected === 'merged';
  const openKey = isEdit ? edit.openKey : openRow;
  const open = isEdit ? edit.onOpen : setOpenRow;
  const rowKeys = [
    ...(isEdit ? edit.sections.flatMap((section) => section.hooks) : sections.flatMap((section) => section.rows)).map((row) => row.id),
    ...(isMerged ? kinds.map(kindKey) : []),
  ];
  /* Tab reaches one row: the one the keyboard last stood on, else the open one, else the first. */
  const focusKey = [focusRow, openKey].find((key) => key !== null && rowKeys.includes(key)) ?? rowKeys[0] ?? null;
  const control: RowControl = {
    openKey,
    focusKey,
    onToggle: (key) => {
      setFocusRow(key);
      open(key === openKey ? null : key);
    },
  };
  const selectStage = (id: PathStageId) => {
    if (id === selected) return;
    capture();
    setOpenRow(null);
    edit.onOpen(null);
    setFocusRow(null);
    onStage(id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return moveAmongRows(event, setFocusRow);
    const target = event.target as HTMLElement;
    if (openKey === null || !target.closest(`${ROW}, [data-open]`)) return;
    event.stopPropagation();
    if (!target.matches(ROW)) target.closest('[data-open]')?.querySelector<HTMLElement>(ROW)?.focus();
    open(null);
  };

  const hook = pushHookOf(current);
  const pushPrompt = selected === 'push' ? askPushPrompt(path, say) : null;
  const around: RowSurroundings = {
    stage: current,
    host: input.host,
    checkNames: path.checkNames,
    ciMarks,
    onAskJob: onAskAgent && ((job: JobRow) => onAskAgent(askJobPrompt(job, say))),
  };
  const drawn = (side: 'left' | 'right') => {
    const own = sections.filter((section) => section.side === side);
    return own.length === 0 ? null : (
      <div className="flex min-w-0 flex-col gap-9">
        {own.map((section) => <ChecksSection key={section.id} section={section} around={around} control={control} onFocusKey={setFocusRow} say={say} />)}
      </div>
    );
  };
  const times =
    selected === 'push' && pushTimes.state !== 'absent' && hasPushTimes(pushTimes, hook?.path ?? null) ? (
      <ChecksPushTimes state={pushTimes} hookPath={hook?.path ?? null} onAskRecord={onAskAgent && (() => onAskAgent(askRecordPrompt(hook?.path ?? null, say)))} say={say} />
    ) : null;
  const empty = isEdit ? edit.empty : current.empty;
  const programs = path.programs.state === 'unreadable' && (selected === 'push' || selected === 'pullRequest') ? path.programs.path : null;

  const nothing = path.stages.every((entry) => entry.empty);
  const list = nothing ? (
    <EmptyState title={say('checks.empty.title')} description={say('checks.empty.body')} />
  ) : (
    // The open row's surface stands 12px past its column at both sides, inside what the swap clips.
    <div
      ref={hostRef}
      role="tabpanel"
      id={STAGE_PANEL_ID}
      aria-labelledby={stageTabId(selected)}
      data-testid="harness-items"
      onKeyDown={onKeyDown}
      className="-mx-3 mt-3 min-w-0 overflow-x-clip px-3"
    >
      <div key={selected} data-checks-list={selected} className="motion-swap-in flex min-w-0 flex-col gap-7">
        <StageHead
          id={headingId}
          name={say(definition.nameKey)}
          happens={happensWords(current, path, say)}
          aside={everyTool && !definition.filtered ? say('checks.everyTool') : null}
          hook={hook}
          onAsk={onAskAgent && pushPrompt !== null ? () => onAskAgent(pushPrompt) : null}
          say={say}
        />
        {programs !== null ? <p className={NOTE}>{say('checks.path.programsUnreadable', { file: programs })}</p> : null}
        {empty && !(current.zone === 'ci' && !path.hasCi) ? <p className={NOTE}>{say('checks.path.none')}</p> : null}
        {isEdit ? (
          <>
            {edit.lead}
            <EditSections edit={edit} control={control} onFocusKey={setFocusRow} say={say} />
            {edit.reading}
          </>
        ) : (
          <StageColumns wide={selected === 'push' ? 'right' : 'left'} left={selected === 'push' ? times : drawn('left')} right={drawn('right')} />
        )}
        {!isMerged || !missedPlace ? null
        : kinds.length > 0 ? <MissedKinds kinds={kinds} place={missedPlace} control={control} onFocusKey={setFocusRow} say={say} />
        : <MissedPress place={missedPlace} say={say} />}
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
      <HarnessPanes columns="single">
        <HarnessListPane scrollKey={scrollKey} className="pr-10">
          {prelude}
          {nothing ? <h2 id={titleId} className="sr-only">{say('checks.empty.title')}</h2> : header(path)}
          {notices}
          <ChecksPathBand stages={path.stages} missedCount={nothing ? 0 : kinds.length} selected={selected} onSelect={selectStage} say={say} />
          {list}
        </HarnessListPane>
      </HarnessPanes>
    </section>
  );
}
