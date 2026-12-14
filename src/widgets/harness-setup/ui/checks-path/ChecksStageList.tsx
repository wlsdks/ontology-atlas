import { useId, useState, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { Button, RowButton } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { CheckProgramsSummary, PathGroup, PathRow, PathStage } from '../../model/checks-path/checks-path-types';
import { PATH_MARKS, PATH_STAGES } from '../../model/checks-path/path-definition';
import { HarnessMark } from './HarnessMark';
import { drawnGroups, GROUP_ROWS_SHOWN } from './stage-rows';
import { commandRowName } from './path-words';

type Say = (key: string, values?: Record<string, string | number>) => string;

const MONO_CELL = 'min-w-0 truncate font-mono text-label text-[color:var(--color-text-tertiary)]';
const NAME_CELL = 'min-w-0 truncate text-body';
const PAIR_COLUMNS = 'grid grid-cols-[minmax(0,13.5rem)_minmax(0,1fr)] items-center gap-x-3';
const END_COLUMNS = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3';

/** What a row says: its name, and the command, path or file beside it. */
function rowCells(row: PathRow, say: Say, selected: boolean): ReactNode {
  const ink = selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]';
  switch (row.kind) {
    case 'hook':
      return (
        <>
          <span className={cn(NAME_CELL, 'font-mono text-label', ink)}>{row.name}</span>
          <span className={MONO_CELL}>{row.path}</span>
        </>
      );
    case 'command':
      return (
        <>
          {row.command.tool ? (
            <span className={cn(NAME_CELL, ink)}>{say(`checks.path.tool.${row.command.tool}`)}</span>
          ) : (
            <span className={cn(NAME_CELL, 'font-mono text-label', ink)}>{commandRowName(row.command)}</span>
          )}
          <span className={MONO_CELL}>{row.command.written}</span>
        </>
      );
    case 'job':
      return (
        <>
          <span className={cn(NAME_CELL, ink)}>{row.name}</span>
          <span className={cn(MONO_CELL, 'text-right text-[color:var(--color-text-quaternary)]')}>{row.workflowFile}</span>
        </>
      );
    case 'workflow':
      return row.readable ? (
        <>
          <span className={cn(NAME_CELL, ink)}>{row.name}</span>
          <span className={cn(MONO_CELL, 'text-right text-[color:var(--color-text-quaternary)]')}>{row.file}</span>
        </>
      ) : (
        <>
          <span className="flex min-w-0 flex-col">
            <span className={cn(NAME_CELL, 'font-mono text-label', ink)}>{row.file}</span>
            <span className="text-pretty text-label text-[color:var(--color-text-tertiary)]">{say('checks.path.unreadable')}</span>
          </span>
          <span className={cn(MONO_CELL, 'text-right text-[color:var(--color-text-quaternary)]')}>{row.path}</span>
        </>
      );
  }
}

function GroupBlock({
  group,
  stage,
  headingId,
  selectedId,
  onSelect,
  say,
}: {
  group: PathGroup;
  stage: PathStage;
  headingId: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  say: Say;
}) {
  const [open, setOpen] = useState(false);
  const definition = PATH_STAGES.find((entry) => entry.id === stage.id)!.groups.find((entry) => entry.id === group.id);
  const mark = group.mark ? PATH_MARKS.find((entry) => entry.id === group.mark) : undefined;
  const ownHeadingId = `${headingId}-${group.id}`;
  const foldable = group.rows.length > GROUP_ROWS_SHOWN;
  const pastFold = foldable && group.rows.slice(GROUP_ROWS_SHOWN).some((row) => row.id === selectedId);
  const rows = !foldable || open || pastFold ? group.rows : group.rows.slice(0, GROUP_ROWS_SHOWN);
  const listId = `${ownHeadingId}-list`;
  const columns = group.rows[0]?.kind === 'job' || group.rows[0]?.kind === 'workflow' ? END_COLUMNS : PAIR_COLUMNS;
  return (
    <section data-checks-group={group.id} aria-labelledby={definition?.headingKey ? ownHeadingId : headingId} className="flex flex-col">
      {definition?.headingKey ? (
        <h4
          id={ownHeadingId}
          className="flex h-8 items-center gap-2 px-2.5 pt-1.5 text-label font-[var(--font-weight-signature)] text-[color:var(--color-text-tertiary)]"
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
      <ul id={listId} role="listbox" aria-labelledby={definition?.headingKey ? ownHeadingId : headingId} className="flex flex-col">
        {rows.map((row) => {
          const selected = row.id === selectedId;
          return (
            <li role="none" key={row.id} className="border-b border-[color:var(--color-border-soft)]">
              <RowButton
                role="option"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                data-option-key={row.id}
                data-checks-row={row.kind}
                active={selected}
                hoverSurface="lift"
                size="md"
                onClick={() => onSelect(row.id)}
                className={cn(columns, 'w-full')}
              >
                {rowCells(row, say, selected)}
              </RowButton>
            </li>
          );
        })}
      </ul>
      {foldable ? (
        <div className="px-1 pt-1.5">
          <Button variant="ghost" size="sm" data-testid="checks-group-toggle" aria-expanded={rows.length === group.rows.length} aria-controls={listId} onClick={() => setOpen(!(open || pastFold))}>
            {rows.length === group.rows.length ? say('checks.showFewer') : say('checks.showAll', { count: group.rows.length })}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/**
 * One stage's contents under its heading: its name, when it runs, then its groups in the model's
 * order. Edit draws the hook list the other tabs share; an empty stage says why in place.
 */
export function ChecksStageList({
  stage,
  selectedId,
  onSelect,
  edit,
  everyTool,
  hasCi,
  programs,
  onAskPush,
  say,
}: {
  stage: PathStage;
  selectedId: string | null;
  onSelect: (id: string) => void;
  edit: { list: ReactNode; empty: boolean };
  everyTool: boolean;
  hasCi: boolean;
  programs: CheckProgramsSummary;
  /** Drafts the question about what push misses; null hides the action. */
  onAskPush: (() => void) | null;
  say: Say;
}) {
  const headingId = useId();
  const definition = PATH_STAGES.find((entry) => entry.id === stage.id)!;
  const empty = stage.id === 'edit' ? edit.empty : stage.empty;
  const note = (text: string) => <p className="px-2.5 py-4 text-pretty text-body text-[color:var(--color-text-tertiary)]">{text}</p>;
  return (
    <div data-checks-list={stage.id} className="flex min-w-0 flex-col">
      <div className="flex min-h-10 min-w-0 items-baseline gap-2.5 border-b border-[color:var(--color-border-strong)] px-2.5 py-2">
        <span aria-hidden className="size-2.5 shrink-0 self-center rounded-full bg-[color:var(--color-text-primary)] ring-[3px] ring-[color:var(--color-indigo-a16)]" />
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
      {programs.state === 'unreadable' && (stage.id === 'push' || stage.id === 'pullRequest')
        ? note(say('checks.path.programsUnreadable', { file: programs.path }))
        : null}
      {stage.id === 'edit' ? (
        <div className="pt-1">{edit.empty ? note(say('checks.path.none')) : edit.list}</div>
      ) : empty ? (
        note(definition.zone === 'ci' && !hasCi ? say('checks.path.noCi') : say('checks.path.none'))
      ) : (
        <div className="flex flex-col pt-1">
          {drawnGroups(stage).map((group) => (
            <GroupBlock key={group.id} group={group} stage={stage} headingId={headingId} selectedId={selectedId} onSelect={onSelect} say={say} />
          ))}
        </div>
      )}
    </div>
  );
}
