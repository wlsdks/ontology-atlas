import { useRef, useState, type ReactNode } from 'react';

import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { Button } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { AlsoInCi } from '../../model/checks-path/also-in-ci';
import type { CommandFact, CommandRow, GitHookRow, HostSystem, JobRow, PathRow, PathStage, WorkflowRow } from '../../model/checks-path/checks-path-types';
import { detailFor, PATH_MARKS } from '../../model/checks-path/path-definition';
import { UNDER_COMMAND } from './checks-columns';
import { CommandWords } from './CommandWords';
import { CopyButton } from './CopyButton';
import { checkName, listShown, readyOnly, runsOnLabel, runsOnSaysMore, verdictText, whenLines, type VerdictList, type VerdictSentence } from './path-words';
import { workflowWhens } from './stage-rows';

type Say = (key: string, values?: Record<string, string | number>) => string;

/** Stands in for a list inside a sentence, so the list can be drawn with its "and N more" button. */
const SLOT = '\u2063';

const LABEL = 'text-body text-[color:var(--color-text-tertiary)]';
const MONO = 'font-mono text-code';
const NOTE = 'text-pretty text-body text-[color:var(--color-text-secondary)]';

/** A list of checks inside a sentence: six, then "and N more" as a button that opens the rest. */
function SlotList({ items, say }: { items: readonly string[]; say: Say }) {
  const [open, setOpen] = useState(false);
  const { shown, more } = listShown(items, open);
  if (more === 0) return <span className={MONO}>{shown.join(', ')}</span>;
  const [, tail = ''] = say('checks.path.listMore', { list: SLOT, count: more }).split(SLOT);
  return (
    <>
      <span className={MONO}>{shown.join(', ')}</span>
      {tail.match(/^\s*/)?.[0]}
      <button
        type="button"
        data-testid="checks-list-more"
        onClick={() => setOpen(true)}
        className="text-[color:var(--color-indigo-accent)] underline-offset-2 hover:underline"
      >
        {tail.trim()}
      </button>
    </>
  );
}

function SentenceText({ sentence, say }: { sentence: VerdictSentence; say: Say }) {
  if (!sentence.list) return <>{say(sentence.key, sentence.values)}</>;
  const [before = '', after = ''] = say(sentence.key, { ...sentence.values, [sentence.list.name]: SLOT }).split(SLOT);
  return (
    <>
      {before}
      <SlotList items={sentence.list.items} say={say} />
      {after}
    </>
  );
}

/** Checks under one label, each a chip that wraps a long command between its words, read in full. */
function CheckChips({ list, say }: { list: VerdictList; say: Say }) {
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const focusIntent = useFocusIntent();
  const { shown, more } = listShown(list.items, open);
  return (
    <div data-checks-verdict-list={list.labelKey} className="flex flex-col gap-1.5">
      <span className={LABEL}>{say(list.labelKey)}</span>
      <ul ref={listRef} tabIndex={-1} className="flex flex-wrap items-center gap-1.5 rounded-micro">
        {shown.map((item) => (
          <li key={item} className="max-w-full rounded-micro bg-[color:var(--color-overlay-2)] px-1.5 py-0.5 font-mono text-label text-[color:var(--color-text-secondary)]">
            <CommandWords text={item} />
          </li>
        ))}
        {more > 0 ? (
          <li>
            <button
              type="button"
              data-testid="checks-list-more"
              onClick={() => {
                setOpen(true);
                focusIntent.focus(listRef);
              }}
              className="text-label text-[color:var(--color-indigo-accent)] underline-offset-2 hover:underline"
            >
              {say('checks.path.listMore', { list: '', count: more }).trim()}
            </button>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/** An open row's facts, each a label and its value, then the row's presses under the values. */
function Facts({ rows, presses }: { rows: readonly { label: string; value: ReactNode }[]; presses: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 gap-y-2">
        {rows.map((row, index) => (
          <div key={index} className="col-span-2 grid grid-cols-subgrid">
            <dt className={`[overflow-wrap:anywhere] ${LABEL}`}>{row.label}</dt>
            <dd className="min-w-0 text-pretty text-body text-[color:var(--color-text-primary)]">{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-2 pl-[7.5rem]">{presses}</div>
    </div>
  );
}

function CommandLines({ commands }: { commands: readonly CommandFact[] }) {
  return (
    <span className={`flex flex-col gap-1 ${MONO}`}>
      {commands.map((command, index) => (
        <span key={`${index}:${command.written}`} className="block pl-[2ch] -indent-[2ch]">
          <CommandWords text={command.written} />
        </span>
      ))}
    </span>
  );
}

function CopyCommands({ commands, say }: { commands: readonly CommandFact[]; say: Say }) {
  if (commands.length === 0) return null;
  return <CopyButton lines={commands.map((command) => command.written)} label={say('checks.path.copyCommand')} say={say} testId="checks-copy-command" />;
}

const CopyPath = ({ path, say }: { path: string; say: Say }) => <CopyButton lines={[path]} label={say('loop.copyPath')} say={say} testId="checks-copy-path" />;

/** A Push command's own cell already holds it in full, so its facts stand under it without labels. */
function CommandFacts({ row, ciAnswer, checkNames, say }: { row: CommandRow; ciAnswer: AlsoInCi | null; checkNames: ReadonlyMap<string, string>; say: Say }) {
  const { command } = row;
  const file = '.github/check-programs.yml';
  const declared =
    command.declared === null ? null
    : command.declared.length === 0 ? say('checks.path.runsNoCheck', { file })
    : say('checks.path.declared', { file, checks: command.declared.map((id) => checkName(checkNames.get(id) ?? id, command.written)).join(', ') });
  const notes = [
    declared,
    detailFor(row).sections.includes('cantTellWhy') ? say('checks.path.cantTellWhy') : null,
    ciAnswer?.state === 'ci' ? say('checks.path.alsoInCiJobs', { jobs: ciAnswer.jobs.map((job) => `${job.workflowFile} · ${job.name}`).join(', ') }) : null,
  ].filter((note): note is string => note !== null);
  return (
    <div className={`flex flex-col items-start gap-2.5 ${UNDER_COMMAND}`}>
      {notes.length > 0 ? (
        <div className="flex flex-col gap-1">
          {notes.map((note) => <p key={note} className={NOTE}>{note}</p>)}
        </div>
      ) : null}
      <CopyCommands commands={[command]} say={say} />
    </div>
  );
}

function Verdict({ job, host, say }: { job: JobRow; host: HostSystem; say: Say }) {
  const { sentences, lists } = verdictText(job.verdict, host);
  const mark = PATH_MARKS.find((entry) => entry.id === job.verdict.mark)!;
  return (
    <div data-checks-verdict={job.verdict.mark} className="flex min-w-0 flex-col gap-2.5">
      <p>
        {sentences.length === 0 ? say('checks.path.verdictLead', { mark: say(mark.labelKey) }) : null}
        {sentences.map((sentence, index) => (
          <span key={sentence.key}>
            {index > 0 ? ' ' : null}
            <SentenceText sentence={sentence} say={say} />
          </span>
        ))}
      </p>
      {lists.map((list) => <CheckChips key={list.labelKey} list={list} say={say} />)}
    </div>
  );
}

function JobWhen({ job, say }: { job: JobRow; say: Say }) {
  const { condition } = job;
  return (
    <>
      {whenLines([job.when], say).map((line) => <span key={line} className="block">{line}</span>)}
      {condition === null ? null : readyOnly(condition) ? (
        <span className="block text-[color:var(--color-text-secondary)]">{say('checks.path.readyOnly')}</span>
      ) : (
        <>
          <span className="block text-[color:var(--color-text-secondary)]">{say('checks.path.conditional')}</span>
          <code data-checks-condition className={`mt-1 block [overflow-wrap:anywhere] text-[color:var(--color-text-secondary)] ${MONO}`}>{condition}</code>
        </>
      )}
    </>
  );
}

function JobFacts({ row, host, onAsk, say }: { row: JobRow; host: HostSystem; onAsk: ((job: JobRow) => void) | null; say: Say }) {
  const asks = onAsk !== null && detailFor(row).actions.includes('askJob');
  return (
    <Facts
      rows={[
        { label: say('checks.path.here'), value: <Verdict job={row} host={host} say={say} /> },
        { label: say('checks.path.when'), value: <JobWhen job={row} say={say} /> },
        ...(row.commands.length > 0 ? [{ label: say('checks.path.command'), value: <CommandLines commands={row.commands} /> }] : []),
        ...(runsOnSaysMore(row.runsOn) ? [{ label: say('checks.path.runsOn'), value: row.runsOn.map(runsOnLabel).join(', ') }] : []),
      ]}
      presses={
        <>
          <CopyCommands commands={row.commands} say={say} />
          <CopyPath path={row.workflowPath} say={say} />
          {asks ? (
            <Button variant="outline" size="xs" data-testid="checks-ask-agent" onClick={() => onAsk(row)} className="h-auto min-h-7 max-w-full py-1 text-left whitespace-normal">
              <AtlasIcon name="agents" size={ICON_SIZE.md} />
              {say('checks.path.askJob')}
            </Button>
          ) : null}
        </>
      }
    />
  );
}

function WorkflowFacts({ row, stage, say }: { row: WorkflowRow; stage: PathStage; say: Say }) {
  const jobs = row.jobs.filter((job) => job.commands.length > 0);
  return (
    <Facts
      rows={
        row.readable
          ? [
              { label: say('checks.path.when'), value: whenLines(workflowWhens(stage, row), say).map((line) => <span key={line} className="block">{line}</span>) },
              ...jobs.map((job) => ({ label: job.name, value: <CommandLines commands={job.commands} /> })),
            ]
          : [{ label: say('checks.path.here'), value: say('checks.path.unreadable') }]
      }
      presses={
        <>
          <CopyCommands commands={jobs.flatMap((job) => job.commands)} say={say} />
          <CopyPath path={row.path} say={say} />
        </>
      }
    />
  );
}

function HookFacts({ row, say }: { row: GitHookRow; say: Say }) {
  return (
    <Facts
      rows={[
        { label: say('checks.path.here'), value: say('checks.path.hooksFolder', { folder: row.folder }) },
        ...(row.commands.length > 0 ? [{ label: say('checks.path.command'), value: <CommandLines commands={row.commands} /> }] : []),
      ]}
      presses={
        <>
          <CopyCommands commands={row.commands} say={say} />
          <CopyPath path={row.path} say={say} />
        </>
      }
    />
  );
}

/**
 * What an open row tells: here, when, then the command as written, and the presses that copy them.
 * Nothing here runs a command; Ask only drafts a message.
 */
export function RowFacts({
  row,
  stage,
  host,
  checkNames,
  ciAnswer,
  onAskJob,
  say,
}: {
  row: PathRow;
  stage: PathStage;
  host: HostSystem;
  checkNames: ReadonlyMap<string, string>;
  /** Whether a pull request's CI runs this Push command too. */
  ciAnswer: AlsoInCi | null;
  /** Drafts the question about one job; null hides the press. */
  onAskJob: ((job: JobRow) => void) | null;
  say: Say;
}) {
  const facts =
    row.kind === 'command' ? <CommandFacts row={row} ciAnswer={ciAnswer} checkNames={checkNames} say={say} />
    : row.kind === 'job' ? <JobFacts row={row} host={host} onAsk={onAskJob} say={say} />
    : row.kind === 'workflow' ? <WorkflowFacts row={row} stage={stage} say={say} />
    : <HookFacts row={row} say={say} />;
  return <div data-testid="checks-detail" data-checks-detail={row.kind} data-checks-row-id={row.id}>{facts}</div>;
}
