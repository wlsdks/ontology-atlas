import { Fragment, useId, useState, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { Button, RowButton } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { CheckProgramsSummary, PathGroup, PathRow, PathStage } from '../../model/checks-path/checks-path-types';
import { PATH_MARKS, PATH_STAGES } from '../../model/checks-path/path-definition';
import type { AlsoInCi } from '../../model/checks-path/also-in-ci';
import { CELL_GAP, END_GRID, PAIR_GRID, SUBGRID } from './checks-columns';
import { HarnessMark } from './HarnessMark';
import { drawnGroups, GROUP_ROWS_SHOWN } from './stage-rows';
import { commandRowName } from './path-words';

type Say = (key: string, values?: Record<string, string | number>) => string;

const MONO_CELL = 'min-w-0 truncate font-mono text-label text-[color:var(--color-text-tertiary)]';
const NAME_CELL = 'min-w-0 truncate text-body';
const FILE_CELL = cn(MONO_CELL, 'text-[color:var(--color-text-quaternary)]');

/** What a row says: its name, and the command, path or file beside it. */
function rowCells(row: PathRow, say: Say): ReactNode {
  const ink = 'text-[color:var(--color-text-secondary)]';
  switch (row.kind) {
    case 'hook':
      return (
        <>
          <span className={cn(NAME_CELL, 'font-mono text-label', ink)} title={row.name}>{row.name}</span>
          <span className={MONO_CELL} title={row.path}>{row.path}</span>
        </>
      );
    case 'command':
      return (
        <>
          {row.command.tool ? (
            <span className={cn(NAME_CELL, ink)} title={`${say(`checks.path.tool.${row.command.tool}`)} · ${commandRowName(row.command)}`}>
              {say(`checks.path.tool.${row.command.tool}`)}
              <span className="font-mono text-label text-[color:var(--color-text-tertiary)]"> · {commandRowName(row.command)}</span>
            </span>
          ) : (
            <span className={cn(NAME_CELL, 'font-mono text-label', ink)} title={commandRowName(row.command)}>{commandRowName(row.command)}</span>
          )}
          {/* A row whose name already is the whole command leaves the second column empty. */}
          {commandRowName(row.command) === row.command.written ? (
            <span className={MONO_CELL} />
          ) : (
            <span className={MONO_CELL} title={row.command.written}>{row.command.written}</span>
          )}
        </>
      );
    case 'job':
      return (
        <>
          <span className={cn(NAME_CELL, ink)} title={row.name}>{row.name}</span>
          <span className={FILE_CELL} title={row.workflowFile}>{row.workflowFile}</span>
        </>
      );
    case 'workflow':
      return row.readable ? (
        <>
          <span className={cn(NAME_CELL, ink)} title={row.name}>{row.name}</span>
          <span className={FILE_CELL} title={row.file}>{row.file}</span>
        </>
      ) : (
        <>
          <span className="flex min-w-0 flex-col">
            <span className={cn(NAME_CELL, 'font-mono text-label', ink)}>{row.file}</span>
            <span className="text-pretty text-label text-[color:var(--color-text-tertiary)]">{say('checks.path.unreadable')}</span>
          </span>
          <span className={FILE_CELL}>{row.path}</span>
        </>
      );
  }
}

/** Whether CI runs a Push command too: a dot, a dash, or a question; the words are read, not the mark. */
function CiMark({ answer, say }: { answer: AlsoInCi; say: Say }) {
  const words = say(answer.state === 'ci' ? 'checks.path.alsoInCiYes' : answer.state === 'local' ? 'checks.path.alsoInCiNo' : 'checks.path.alsoInCiUnknown');
  return (
    <span data-checks-ci={answer.state} title={words} className="flex min-w-0 items-center text-label text-[color:var(--color-text-tertiary)]">
      <span aria-hidden className="inline-grid w-3 place-items-center">
        {answer.state === 'ci' ? (
          <span className="size-2 rounded-full bg-[color:var(--color-text-tertiary)]" />
        ) : answer.state === 'local' ? (
          '—'
        ) : (
          <span className="text-[color:var(--color-text-quaternary)]">?</span>
        )}
      </span>
      <span className="sr-only">{words}</span>
    </span>
  );
}

function GroupBlock({
  group,
  stage,
  headingId,
  focusId,
  docked,
  ciMarks,
  onSelect,
  say,
}: {
  group: PathGroup;
  stage: PathStage;
  headingId: string;
  /** The one row Tab reaches: the row last opened, or the stage's first. */
  focusId: string | null;
  /** The detail stands in the docked inspector: a row is selected, not opened. */
  docked: boolean;
  ciMarks: ReadonlyMap<string, AlsoInCi> | null;
  onSelect: (id: string) => void;
  say: Say;
}) {
  const [open, setOpen] = useState(false);
  const definition = PATH_STAGES.find((entry) => entry.id === stage.id)!.groups.find((entry) => entry.id === group.id);
  const mark = group.mark ? PATH_MARKS.find((entry) => entry.id === group.mark) : undefined;
  const ownHeadingId = `${headingId}-${group.id}`;
  const foldable = group.rows.length > GROUP_ROWS_SHOWN;
  const pastFold = foldable && group.rows.slice(GROUP_ROWS_SHOWN).some((row) => row.id === focusId);
  const rows = !foldable || open || pastFold ? group.rows : group.rows.slice(0, GROUP_ROWS_SHOWN);
  const listId = `${ownHeadingId}-list`;
  return (
    <div data-checks-group={group.id} className={SUBGRID}>
      {definition?.headingKey ? (
        <h4
          id={ownHeadingId}
          className="col-span-full flex h-8 items-center gap-2 px-2.5 pt-1.5 text-label font-[var(--font-weight-signature)] text-[color:var(--color-text-tertiary)]"
        >
          {mark ? (
            <span className="text-[color:var(--color-text-secondary)]">
              <HarnessMark shape={mark.shape} />
            </span>
          ) : null}
          <span className="truncate">{say(definition.headingKey)}</span>
          <span className="inline-grid h-4 min-w-[1.125rem] place-items-center rounded-micro bg-[color:var(--color-overlay-2)] px-1.5 tabular-nums text-[color:var(--color-text-secondary)]">
            {group.rows.length}
          </span>
          {group.mark === 'cantTell' ? (
            <span className="ml-auto truncate font-normal text-[color:var(--color-text-quaternary)]">{say('checks.path.cantTellWhy')}</span>
          ) : null}
        </h4>
      ) : null}
      <ul id={listId} aria-labelledby={definition?.headingKey ? ownHeadingId : headingId} className={SUBGRID}>
        {rows.map((row) => {
          const mark = ciMarks?.get(row.id);
          const selected = docked && row.id === focusId;
          return (
            <li key={row.id} className={cn(SUBGRID, 'border-b border-[color:var(--color-border-soft)]')}>
              <RowButton
                aria-haspopup={docked ? undefined : 'dialog'}
                aria-current={selected ? 'true' : undefined}
                active={selected}
                tabIndex={row.id === focusId ? 0 : -1}
                data-option-key={row.id}
                data-checks-row={row.kind}
                hoverSurface="lift"
                size="md"
                onClick={() => onSelect(row.id)}
                className={cn(SUBGRID, 'w-full items-center gap-y-0', CELL_GAP)}
              >
                {rowCells(row, say)}
                {mark ? <CiMark answer={mark} say={say} /> : null}
              </RowButton>
            </li>
          );
        })}
      </ul>
      {foldable ? (
        <div className="col-span-full px-1 pt-1.5">
          <Button variant="ghost" size="sm" data-testid="checks-group-toggle" aria-expanded={rows.length === group.rows.length} aria-controls={listId} onClick={() => setOpen(!(open || pastFold))}>
            {rows.length === group.rows.length ? say('checks.showFewer') : say('checks.showAll', { count: group.rows.length })}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * One stage's contents under its heading: its name, when it runs, then its groups in the model's
 * order. Edit draws the hook list the other tabs share; an empty stage says why in place.
 */
export function ChecksStageList({
  stage,
  focusId,
  onSelect,
  edit,
  everyTool,
  hasCi,
  programs,
  onAskPush,
  pushTimes,
  missedPress = null,
  docked = false,
  ciMarks = null,
  say,
}: {
  stage: PathStage;
  focusId: string | null;
  onSelect: (id: string) => void;
  docked?: boolean;
  /** Push's answers to "does CI run it too", by row; null draws no CI column. */
  ciMarks?: ReadonlyMap<string, AlsoInCi> | null;
  edit: { list: ReactNode; empty: boolean };
  everyTool: boolean;
  hasCi: boolean;
  programs: CheckProgramsSummary;
  /** Drafts the question about what push misses; null hides the action. */
  onAskPush: (() => void) | null;
  /** Push's Push times group, drawn after the pre-push row; null draws none. */
  pushTimes: ReactNode;
  /** After merge's request for what the checks missed, above its workflows; null draws none. */
  missedPress?: ReactNode;
  say: Say;
}) {
  const headingId = useId();
  const definition = PATH_STAGES.find((entry) => entry.id === stage.id)!;
  const empty = stage.id === 'edit' ? edit.empty : stage.empty;
  const note = (text: string) => <p className="px-2.5 py-4 text-pretty text-body text-[color:var(--color-text-tertiary)]">{text}</p>;
  return (
    <div data-checks-list={stage.id} className="flex min-w-0 flex-col">
      {/* At least the Ask button's height (2rem) plus the padding and rule, so every stage's list starts at one y. */}
      <div className="flex min-h-[3.0625rem] min-w-0 items-baseline gap-2.5 border-b border-[color:var(--color-border-strong)] px-2.5 py-2">
        <h3 id={headingId} className="shrink-0 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {say(definition.nameKey)}
        </h3>
        <span className="min-w-0 flex-1 text-pretty text-body text-[color:var(--color-text-tertiary)]">{say(definition.whenKey)}</span>
        {everyTool && !definition.filtered ? (
          <span className="shrink-0 text-label text-[color:var(--color-text-tertiary)]">{say('checks.everyTool')}</span>
        ) : null}
        {onAskPush ? (
          <Button variant="outline" size="sm" data-testid="checks-stage-ask" onClick={onAskPush} className="shrink-0 self-center text-[color:var(--color-text-primary)]">
            <AtlasIcon name="agents" size={ICON_SIZE.md} />
            {say('checks.path.askPush')}
          </Button>
        ) : null}
      </div>
      {missedPress}
      {programs.state === 'unreadable' && (stage.id === 'push' || stage.id === 'pullRequest')
        ? note(say('checks.path.programsUnreadable', { file: programs.path }))
        : null}
      {stage.id === 'edit' ? (
        <div className="pt-1">{edit.empty ? note(say('checks.path.none')) : edit.list}</div>
      ) : empty ? (
        note(definition.zone === 'ci' && !hasCi ? say('checks.path.noCi') : say('checks.path.none'))
      ) : (
        <div className={cn(stage.zone === 'ci' ? END_GRID : PAIR_GRID, 'pt-1')}>
          {ciMarks && ciMarks.size > 0 ? (
            <div aria-hidden data-checks-columns className={cn(SUBGRID, 'h-8 items-end px-2.5 pb-1.5 text-label text-[color:var(--color-text-tertiary)]')}>
              <span>{say('checks.path.columnCheck')}</span>
              <span>{say('checks.path.columnCommand')}</span>
              <span>{say('checks.path.alsoInCi')}</span>
            </div>
          ) : null}
          {stage.id === 'push' && !stage.groups.some((group) => group.id === 'hook') ? pushTimes : null}
          {drawnGroups(stage).map((group) => (
            <Fragment key={group.id}>
              <GroupBlock group={group} stage={stage} headingId={headingId} focusId={focusId} docked={docked} ciMarks={ciMarks} onSelect={onSelect} say={say} />
              {stage.id === 'push' && group.id === 'hook' ? pushTimes : null}
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
