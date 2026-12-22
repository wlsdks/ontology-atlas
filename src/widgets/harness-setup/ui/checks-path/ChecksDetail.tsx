import { Copy } from 'lucide-react';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { Fragment, useRef, useState, type ReactNode } from 'react';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { Button } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { CommandFact, HostSystem, JobRow, PathRow, PathStage, WorkflowRow } from '../../model/checks-path/checks-path-types';
import { detailFor, PATH_MARKS, type DetailSectionId } from '../../model/checks-path/path-definition';
import type { AlsoInCi } from '../../model/checks-path/also-in-ci';
import { InspectorLayout } from '../harness-panes';
import { HarnessMark } from './HarnessMark';
import { visibleLines } from '@/shared/lib/agent-request/visible-text';
import { checkName, commandRowName, listShown, readyOnly, runsOnLabel, verdictText, whenLines, type VerdictList, type VerdictSentence } from './path-words';
import { workflowWhens } from './stage-rows';

type Say = (key: string, values?: Record<string, string | number>) => string;

/** Stands in for a list inside a sentence, so the list can be drawn with its "and N more" button. */
const SLOT = '⁣';

const SECTION = 'border-b border-[color:var(--color-border-soft)] px-6 py-3.5 last:border-b-0';
const NOTE = 'text-pretty text-label text-[color:var(--color-text-tertiary)]';
const FACT_LABEL = 'text-label leading-body text-[color:var(--color-text-quaternary)]';

/** Copies `lines` one a line, each without the characters a reader cannot see. */
export function CopyButton({ lines, label, say, testId }: { lines: readonly string[]; label: string; say: Say; testId: string }) {
  const { state, copy } = useCopyFeedback();
  return (
    <Button variant="outline" size="sm" data-testid={testId} onClick={() => void copy(visibleLines(lines))} className="shrink-0 text-[color:var(--color-text-tertiary)]">
      <Copy size={ICON_SIZE.sm} aria-hidden />
      {state === 'copied' ? say('loop.copied') : state === 'failed' ? say('loop.copyFailed') : label}
    </Button>
  );
}

/** A list of checks inside a sentence: six, then "and N more" as a button that opens the rest. */
function SlotList({ items, say }: { items: readonly string[]; say: Say }) {
  const [open, setOpen] = useState(false);
  const { shown, more } = listShown(items, open);
  if (more === 0) return <>{shown.join(', ')}</>;
  const [, tail = ''] = say('checks.path.listMore', { list: SLOT, count: more }).split(SLOT);
  return (
    <>
      {shown.join(', ')}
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

function CommandsBlock({ commands, label, say }: { commands: readonly CommandFact[]; label: string; say: Say }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className={FACT_LABEL}>{label}</span>
        <CopyButton lines={commands.map((command) => command.written)} label={say('checks.path.copyCommand')} say={say} testId="checks-copy-command" />
      </div>
      <CodeLines commands={commands} />
    </div>
  );
}

function CodeLines({ commands }: { commands: readonly CommandFact[] }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-recessed)] px-2.5 py-2 font-mono text-label text-[color:var(--color-text-secondary)]">
      {commands.map((command, index) => (
        <div key={`${index}:${command.written}`} className="pl-[2ch] -indent-[2ch]">
          <span className="text-[color:var(--color-text-quaternary)]">$ </span>
          <CommandWords text={command.written} />
        </div>
      ))}
    </div>
  );
}

/**
 * A command that wraps between its words, never at a hyphen inside one (`--manifest-path`); a word
 * wider than the line still breaks anywhere. The spaces stay text, so a copy reads the command.
 */
function CommandWords({ text }: { text: string }) {
  return text.split(' ').map((word, index) => (
    <Fragment key={index}>
      {index > 0 ? ' ' : null}
      <span className="inline-block max-w-full indent-0 [overflow-wrap:anywhere]">{word}</span>
    </Fragment>
  ));
}

/** Checks under one label, each a chip that wraps a long command between its words, read in full. */
function CheckChips({ list, say }: { list: VerdictList; say: Say }) {
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const focusIntent = useFocusIntent();
  const { shown, more } = listShown(list.items, open);
  return (
    <div data-checks-verdict-list={list.labelKey} className="flex flex-col gap-1.5">
      <span className={FACT_LABEL}>{say(list.labelKey)}</span>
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

function Verdict({ job, host, say }: { job: JobRow; host: HostSystem; say: Say }) {
  const mark = PATH_MARKS.find((entry) => entry.id === job.verdict.mark)!;
  const { sentences, lists } = verdictText(job.verdict, host);
  return (
    <div data-checks-verdict={job.verdict.mark} className="flex items-start gap-2.5">
      <span className="mt-1 text-[color:var(--color-text-secondary)]">
        <HarnessMark shape={mark.shape} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="min-w-0 text-pretty text-body text-[color:var(--color-text-secondary)]">
          <b className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{say('checks.path.verdictLead', { mark: say(mark.labelKey) })}</b>{' '}
          {sentences.map((sentence, index) => (
            <span key={sentence.key}>
              {index > 0 ? ' ' : null}
              <SentenceText sentence={sentence} say={say} />
            </span>
          ))}
        </p>
        {lists.map((list) => (
          <CheckChips key={list.labelKey} list={list} say={say} />
        ))}
      </div>
    </div>
  );
}

function Facts({ rows }: { rows: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[4.75rem_minmax(0,1fr)] gap-x-3 gap-y-2">
      {rows.map((row) => (
        <div key={row.label} className="col-span-2 grid grid-cols-subgrid">
          <dt className={FACT_LABEL}>{row.label}</dt>
          <dd className="min-w-0 text-pretty text-body text-[color:var(--color-text-secondary)]">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function titleOf(row: PathRow, say: Say): { eyebrow: ReactNode; title: string; mono: boolean } {
  switch (row.kind) {
    case 'hook':
      return { eyebrow: null, title: row.name, mono: true };
    case 'command':
      return { eyebrow: row.hook, title: row.command.tool ? say(`checks.path.tool.${row.command.tool}`) : commandRowName(row.command), mono: !row.command.tool };
    case 'job':
      return {
        eyebrow: (
          <>
            {row.workflowName} · <span className="font-mono text-[color:var(--color-text-quaternary)]">{row.workflowFile}</span>
          </>
        ),
        title: row.name,
        mono: false,
      };
    case 'workflow':
      return { eyebrow: null, title: row.readable ? row.name : row.file, mono: !row.readable };
  }
}

/**
 * The selected row's detail, sections and actions in `PATH_DETAILS` order: where it is written, why
 * a job sits in its group, when it runs and the commands as written, then Ask an agent where there
 * is a question. Nothing here runs a command; Ask only drafts a message.
 */
export function ChecksDetail({
  row,
  stage,
  host,
  checkNames,
  headingId,
  askPrompt,
  onAskAgent,
  close = null,
  ciAnswer = null,
  stageAction = null,
  say,
}: {
  row: PathRow;
  stage: PathStage;
  host: HostSystem;
  checkNames: ReadonlyMap<string, string>;
  headingId: string;
  /** The question Ask an agent drafts for this row; null hides the action. */
  askPrompt: string | null;
  onAskAgent: ((prompt: string) => void) | null;
  /** The dialog's close control, drawn beside the title; none in the docked inspector. */
  close?: ReactNode;
  /** Whether a pull request's CI runs this Push command too. */
  ciAnswer?: AlsoInCi | null;
  /** The stage's own action (Push's Ask), pinned in the foot beside the row's. */
  stageAction?: ReactNode;
  say: Say;
}) {
  const { sections, actions } = detailFor(row);
  const { eyebrow, title, mono } = titleOf(row, say);
  const path = row.kind === 'hook' || row.kind === 'workflow' ? row.path : null;
  const has = (section: DetailSectionId) => sections.includes(section);

  const body: ReactNode[] = [];
  if (row.kind === 'hook' && has('hooksFolder')) {
    body.push(<p key="folder" className={NOTE}>{say('checks.path.hooksFolder', { folder: row.folder })}</p>);
  }
  if (row.kind === 'command') {
    body.push(<CommandsBlock key="commands" commands={[row.command]} label={say('checks.path.commands')} say={say} />);
    const declared = row.command.declared;
    if (has('declared') && declared) {
      body.push(
        <p key="declared" className={NOTE}>
          {declared.length === 0
            ? say('checks.path.runsNoCheck', { file: '.github/check-programs.yml' })
            : say('checks.path.declared', { file: '.github/check-programs.yml', checks: declared.map((id) => checkName(checkNames.get(id) ?? id, row.command.written)).join(', ') })}
        </p>,
      );
    }
    if (has('cantTellWhy')) body.push(<p key="why" className={NOTE}>{say('checks.path.cantTellWhy')}</p>);
    if (ciAnswer) body.push(<Facts key="ci" rows={[{ label: say('checks.path.alsoInCi'), value: ciWords(ciAnswer, say) }]} />);
  }
  if (row.kind === 'workflow') {
    if (has('unreadable')) body.push(<p key="unreadable" className="text-pretty text-body text-[color:var(--color-text-secondary)]">{say('checks.path.unreadable')}</p>);
    if (has('when')) body.push(<Facts key="when" rows={[{ label: say('checks.path.when'), value: whenLines(workflowWhens(stage, row), say).join(' · ') }]} />);
    if (has('jobs')) body.push(<WorkflowJobs key="jobs" row={row} say={say} />);
  }

  const jobSections: ReactNode[] =
    row.kind === 'job'
      ? [
          <div key="verdict" className={SECTION}>
            <Verdict job={row} host={host} say={say} />
          </div>,
          <div key="facts" className={`${SECTION} flex flex-col gap-3`}>
            <Facts
              rows={[
                ...(has('runsOn') ? [{ label: say('checks.path.runsOn'), value: row.runsOn.map(runsOnLabel).join(', ') }] : []),
                {
                  label: say('checks.path.when'),
                  value: (
                    <>
                      {whenLines([row.when], say).map((line) => (
                        <span key={line} className="block">{line}</span>
                      ))}
                      {row.condition !== null ? (
                        readyOnly(row.condition) ? (
                          <span className="block text-[color:var(--color-text-tertiary)]">{say('checks.path.readyOnly')}</span>
                        ) : (
                          <>
                            <span className="block text-[color:var(--color-text-tertiary)]">{say('checks.path.conditional')}</span>
                            <code data-checks-condition className="mt-1 block [overflow-wrap:anywhere] font-mono text-label text-[color:var(--color-text-tertiary)]">{row.condition}</code>
                          </>
                        )
                      ) : null}
                    </>
                  ),
                },
              ]}
            />
            {has('commands') ? <CommandsBlock commands={row.commands} label={say('checks.path.commands')} say={say} /> : null}
          </div>,
        ]
      : [];

  const asks = askPrompt !== null && onAskAgent !== null && actions.includes('askJob');
  return (
    <InspectorLayout
      data-testid="checks-detail"
      data-checks-detail={row.kind}
      data-checks-row-id={row.id}
      bodyClassName="p-0"
      head={
        <>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              {eyebrow ? <p className="truncate text-label text-[color:var(--color-text-tertiary)]">{eyebrow}</p> : null}
              <h3 id={headingId} className={`mt-1 [overflow-wrap:anywhere] text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] ${mono ? 'font-mono' : ''}`}>
                {title}
              </h3>
            </div>
            {close}
          </div>
          {path ? (
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="min-w-0 font-mono text-label text-[color:var(--color-text-quaternary)] [overflow-wrap:anywhere]">{path}</span>
              {actions.includes('copyPath') ? <CopyButton lines={[path]} label={say('loop.copyPath')} say={say} testId="checks-copy-path" /> : null}
            </div>
          ) : null}
        </>
      }
      foot={
        asks || stageAction ? (
          <div className="flex flex-wrap items-center gap-2">
            {asks ? (
              <Button
                variant="outline"
                size="md"
                data-testid="checks-ask-agent"
                onClick={() => onAskAgent!(askPrompt!)}
                className="h-auto min-h-[var(--control-h-md)] max-w-full justify-center py-1.5 text-center whitespace-normal text-[color:var(--color-text-primary)]"
              >
                <AtlasIcon name="agents" size={ICON_SIZE.lg} />
                {say('checks.path.askJob')}
              </Button>
            ) : null}
            {stageAction}
          </div>
        ) : null
      }
    >
      {body.length > 0 ? <div className={`${SECTION} flex flex-col gap-3`}>{body}</div> : null}
      {jobSections}
    </InspectorLayout>
  );
}

/** What the files say about CI running a Push command too, as a sentence. */
function ciWords(answer: AlsoInCi, say: Say): string {
  if (answer.state === 'ci') return say('checks.path.alsoInCiJobs', { jobs: answer.jobs.map((job) => `${job.workflowFile} · ${job.name}`).join(', ') });
  return say(answer.state === 'local' ? 'checks.path.alsoInCiNo' : 'checks.path.alsoInCiUnknown');
}

function WorkflowJobs({ row, say }: { row: WorkflowRow; say: Say }) {
  const jobs = row.jobs.filter((job) => job.commands.length > 0);
  if (jobs.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className={FACT_LABEL}>{say('checks.path.jobsIn')}</span>
        <CopyButton
          lines={jobs.flatMap((job) => job.commands.map((command) => command.written))}
          label={say('checks.path.copyCommand')}
          say={say}
          testId="checks-copy-command"
        />
      </div>
      {jobs.map((job) => (
        <div key={job.id} className="flex flex-col gap-1">
          <span className="text-body text-[color:var(--color-text-secondary)]">{job.name}</span>
          <CodeLines commands={job.commands} />
        </div>
      ))}
    </div>
  );
}
