import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import type { AlsoInCi } from '../../model/checks-path/also-in-ci';
import type { HostSystem, JobRow, PathRow, PathStage } from '../../model/checks-path/checks-path-types';
import { ROW_COLUMNS } from './checks-columns';
import type { EditStage } from './edit-stage';
import { OpeningRow, type RowControl } from './OpeningRow';
import { OpeningText } from './OpeningText';
import { commandCellName, runsOnCell } from './path-words';
import { RowFacts } from './RowFacts';
import type { StageSectionRows } from './stage-rows';
import { StageSection } from './StageSection';

type Say = (key: string, values?: Record<string, string | number>) => string;

const NAME = 'min-w-0 truncate text-[color:var(--color-text-primary)]';
const FILE = 'min-w-0 truncate font-mono text-code text-[color:var(--color-text-secondary)]';
const END = 'min-w-0 truncate text-right';
const QUIET = 'text-[color:var(--color-text-tertiary)]';

/** Where a Push command runs, in words: only here stands out, since nothing after a push would catch what it does. */
function WhereCell({ answer, say }: { answer: AlsoInCi | null; say: Say }) {
  if (answer === null) return <span />;
  const only = answer.state === 'local';
  return (
    <span data-checks-ci={answer.state} className={cn('text-right whitespace-nowrap', only ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : QUIET)}>
      {say(only ? 'checks.path.where.here' : answer.state === 'ci' ? 'checks.path.where.ci' : 'checks.path.where.cantTell')}
    </span>
  );
}

function cellsOf(row: PathRow, open: boolean, ciAnswer: AlsoInCi | null, say: Say): ReactNode {
  switch (row.kind) {
    case 'command': {
      const name = row.command.tool ? say(`checks.path.tool.${row.command.tool}`) : commandCellName(row.command);
      return (
        <>
          <span className={NAME} title={name}>{name}</span>
          <OpeningText text={row.command.written} open={open} className="font-mono text-code text-[color:var(--color-text-secondary)]" />
          <WhereCell answer={ciAnswer} say={say} />
        </>
      );
    }
    case 'hook':
      return (
        <>
          <span className={cn(NAME, 'font-mono text-code')}>{row.name}</span>
          <span className={FILE} title={row.path}>{row.path}</span>
          <span className={cn(END, QUIET)}>{say(`checks.path.hookWhen.${row.name}`)}</span>
        </>
      );
    case 'job': {
      const { text, title } = runsOnCell(row.runsOn);
      return (
        <>
          <span className={cn(NAME, open && 'font-[var(--font-weight-emphasis)]')} title={row.name}>{row.name}</span>
          <span className={FILE} title={row.workflowPath}>{row.workflowFile}</span>
          <span className={cn(END, QUIET)} title={title}>{text}</span>
        </>
      );
    }
    case 'workflow':
      return (
        <>
          <span className={cn(NAME, !row.readable && 'font-mono text-code')} title={row.name}>{row.readable ? row.name : row.file}</span>
          <span className={cn(FILE, 'text-right')} title={row.path}>{row.file}</span>
        </>
      );
  }
}

/** What every row of a stage needs beside itself. */
export interface RowSurroundings {
  stage: PathStage;
  host: HostSystem;
  checkNames: ReadonlyMap<string, string>;
  ciMarks: ReadonlyMap<string, AlsoInCi>;
  onAskJob: ((job: JobRow) => void) | null;
}

/** One section of Commit, Push, Pull request or After merge. */
export function ChecksSection({ section, around, control, onFocusKey, say }: {
  section: StageSectionRows;
  around: RowSurroundings;
  control: RowControl;
  onFocusKey: (key: string) => void;
  say: Say;
}) {
  const { title, fact } = section;
  return (
    <StageSection
      id={section.id}
      title={say(title.key, title.values)}
      fact={fact ? say(fact.key, fact.values) : null}
      items={section.rows}
      focusKey={control.focusKey}
      onFold={onFocusKey}
      renderRow={(row) => {
        const ciAnswer = around.ciMarks.get(row.id) ?? null;
        return (
          <OpeningRow
            key={row.id}
            rowKey={row.id}
            kind={row.kind}
            columns={ROW_COLUMNS[row.kind]}
            control={control}
            cells={cellsOf(row, control.openKey === row.id, ciAnswer, say)}
            facts={() => <RowFacts row={row} stage={around.stage} host={around.host} checkNames={around.checkNames} ciAnswer={ciAnswer} onAskJob={around.onAskJob} say={say} />}
          />
        );
      }}
      say={say}
    />
  );
}

/** Edit's sections: the hooks an agent's tool runs, from every settings file the app read. */
export function EditSections({ edit, control, onFocusKey, say }: { edit: EditStage; control: RowControl; onFocusKey: (key: string) => void; say: Say }) {
  return edit.sections.map((section) => (
    <StageSection
      key={section.id}
      id={section.id}
      title={say(`checks.path.section.${section.id}`, { count: section.hooks.length })}
      note={section.notes}
      items={section.hooks}
      focusKey={control.focusKey}
      onFold={onFocusKey}
      renderRow={(hook) => (
        <OpeningRow
          key={hook.id}
          rowKey={hook.id}
          kind="agentHook"
          columns={ROW_COLUMNS.hook}
          control={control}
          title={hook.title}
          cells={
            <>
              <span className="flex min-w-0 items-baseline gap-2">
                <span className={cn(NAME, 'font-mono text-code')}>{hook.name}</span>
                {hook.marks}
              </span>
              <span className={FILE}>{hook.file}</span>
              <span data-hook-when className={cn(END, QUIET)}>{hook.when}</span>
            </>
          }
          facts={() => (
            // The row already names the hook and its file, so the detail's own head and insets leave.
            <div className="group/detail @container/guide-detail [&_dt]:text-body [&_dt]:text-[color:var(--color-text-tertiary)] [&_[data-inspector-body]]:p-0 [&_[data-inspector-foot]]:mt-3 [&_[data-inspector-foot]]:border-0 [&_[data-inspector-foot]]:p-0 [&_[data-inspector-head]]:hidden">
              {hook.detail()}
            </div>
          )}
        />
      )}
      say={say}
    />
  ));
}
