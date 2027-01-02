import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { ReportLine, Section, TaskEnd } from '@/shared/contract/task-asks';
import type { TicketPlace } from '@/shared/contract/tickets';
import type { PlaceOf } from '@/shared/contract/work-changes';
import { cn } from '@/shared/lib/cn';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { useOpenTicket } from '@/shared/lib/tickets/use-tickets';
import { Button } from '@/shared/ui';

import { arrange, type LineSum } from '../../../model/work/changed-parts';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import type { LeftTree } from '../../../model/work/left-to-do';
import type { RecentWork } from '../../../model/work/recent-work';
import { canGoOn } from '../../../model/work/task-terminals';
import { checksBeside } from '../came/checks-seen';
import { blocksOfWords, piecesOf, piecesOfWords } from '../came/said-pieces';
import { SaidText, type NamedFiles } from '../came/SaidText';
import { CheckMark } from '../came/SeenChecksCard';
import { useHeadWords } from '../came/use-came-words';
import { useCheckWords } from '../came/use-check-words';
import { headOf } from '../came/what-came';
import { Lines } from '../Lines';
import { usePlaceName } from '../result/ChangedFiles';
import { RAISED_CLASS } from '../work-classes';

const MOST_LINES = 4;
const MOST_PLACES = 4;
const MOST_COMMITS = 6;
const HEADING_CLASS = 'text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const COUNT_CLASS = 'font-normal tabular-nums text-[color:var(--color-text-tertiary)]';
/** Nothing opens from here: the files are read in the task. */
const NO_FILES: NamedFiles = { listed: [], openPath: null, press: () => undefined, nameOf: (path) => path };

type TitleOf = (concept: string) => string;

/** One earlier work: what it was for, what came of it, and the one press that goes on with it. */
function Card({ name, isCode = false, asked, act, foot, children }: { name: string; isCode?: boolean; asked: string | null; act: ReactNode; foot: ReactNode; children: ReactNode }) {
  return (
    <article aria-label={name} data-testid="work-recent-card" className={cn('motion-swap-in grid grid-cols-[minmax(0,1fr)] gap-5 rounded-panel px-6 py-5 motion-reduce:[animation:none]', RAISED_CLASS)}>
      <header className="flex items-start gap-5">
        <div className="min-w-0 flex-1">
          <h3 title={name} className={cn('line-clamp-2 break-keep wrap-anywhere text-[color:var(--color-text-primary)]', isCode ? 'font-terminal text-title leading-title [font-variant-ligatures:none]' : 'text-question leading-question font-[var(--font-weight-emphasis)]')}>{name}</h3>
          {asked ? <p title={asked} className="mt-1 line-clamp-2 break-keep wrap-anywhere text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{asked}</p> : null}
        </div>
        {act}
      </header>
      {children}
      {foot ? <footer className="flex flex-wrap items-center gap-x-6 gap-y-1 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{foot}</footer> : null}
    </article>
  );
}

const Act = ({ says, isBusy, onPress }: { says: string; isBusy?: boolean; onPress: () => void }) => <Button size="sm" variant="fill" data-testid="work-recent-act" disabled={isBusy} className="min-w-24 flex-none" onClick={onPress}>{says}</Button>;
const BranchName = ({ name }: { name: string }) => <span title={name} className="min-w-0 max-w-80 truncate font-terminal text-code leading-code [font-variant-ligatures:none]">{name}</span>;

/** Lines of an agent under one heading. `isOpen` ones are still to be done, so each has an empty box before it. */
function SaidLines({ title, lines, isOpen = false, titleOf }: { title: string; lines: readonly ReportLine[]; isOpen?: boolean; titleOf: TitleOf }) {
  const t = useTranslations('workStatus.startWork.came');
  if (lines.length === 0) return null;
  const hidden = lines.length - MOST_LINES;
  return (
    <section data-testid="work-recent-said">
      <h4 className={cn(HEADING_CLASS, 'flex gap-2')}>{title}<span className={COUNT_CLASS}>{lines.length}</span></h4>
      <ul className="mt-1 grid gap-1 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
        {lines.slice(0, MOST_LINES).map(({ text, names }, index) => (
          <li key={index} dir="auto" className="flex gap-2.5">
            <span aria-hidden className={cn('flex-none', isOpen ? 'mt-1 size-3.5 rounded-micro border border-[color:var(--color-text-tertiary)]' : 'mx-1.25 mt-2.25 size-1 rounded-full bg-[color:var(--color-text-tertiary)]')} />
            <span className="line-clamp-2 min-w-0 break-keep wrap-anywhere"><SaidText pieces={piecesOf(text, names)} files={NO_FILES} titleOf={titleOf} /></span>
          </li>
        ))}
      </ul>
      {hidden > 0 ? <p className="mt-1.5 pl-6 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{t('more', { count: hidden })}</p> : null}
    </section>
  );
}

const linesIn = (section: Section): readonly ReportLine[] => (section.kind === 'told' ? section.lines : []);

/** What the agent said as it came to rest. Being seen here does not settle it: that is for the task itself. */
function Came({ end: { came }, titleOf, nowMs }: { end: TaskEnd; titleOf: TitleOf; nowMs: number }) {
  const t = useTranslations('workStatus.startWork.came');
  const head = headOf(came);
  const headWords = useHeadWords(head, nowMs);
  const { told } = came;
  if (told.kind === 'report') {
    const { leftOut, notChecked, did } = told.report;
    return (
      <>
        <SaidLines title={t('section.did')} lines={linesIn(did)} titleOf={titleOf} />
        <SaidLines title={t('section.leftOut')} lines={linesIn(leftOut)} isOpen titleOf={titleOf} />
        <SaidLines title={t('section.notChecked')} lines={linesIn(notChecked)} isOpen titleOf={titleOf} />
      </>
    );
  }
  const words = told.kind === 'words' ? blocksOfWords(told.text).filter(({ kind }) => kind === 'words').map(({ text }) => text).join('\n') : '';
  return (
    <section data-testid="work-recent-said">
      <h4 className={cn(HEADING_CLASS, 'flex gap-2')}>{words === '' ? headWords : t('words')}</h4>
      <p dir="auto" className="mt-1.5 line-clamp-5 whitespace-pre-line break-keep wrap-anywhere text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{words === '' ? t('line.words-not-heard') : <SaidText pieces={piecesOfWords(words, [])} files={NO_FILES} titleOf={titleOf} />}</p>
    </section>
  );
}

/** How the checks stand that Atlas saw, above what the agent says of them. Their commands, and whom to ask, are in the task. */
function Checks({ checks, changes }: { checks: TaskEnd['checks']; changes: TaskChangesRead | null }) {
  const t = useTranslations('workStatus.startWork.came.checks');
  const words = useCheckWords();
  const rows = checksBeside(checks, changes)?.rows ?? [];
  if (rows.length === 0) return null;
  return (
    <section data-testid="work-recent-checks">
      <h4 className={HEADING_CLASS}>{t('head')}</h4>
      <ul className="mt-1 grid gap-1 text-body-lg leading-body-lg">
        {rows.map((check) => (
          <li key={check.kind} data-stands={check.stands} className={cn('flex gap-2', check.stands === 'failed' ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-secondary)]')}>
            <CheckMark stands={check.stands} isQuiet={false} className="mt-1" />
            <span className="min-w-0 wrap-anywhere">{check.stands === 'passed' ? t('passed', { names: words.counted([check]) }) : words.of(check)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface ChangedPlace extends LineSum {
  key: string;
  name: string;
}

/** Where the files changed and how much, the most first: each bar beside the longest one. */
function ChangedPlaces({ title, total, places }: { title: string; total: LineSum | null; places: readonly ChangedPlace[] }) {
  const t = useTranslations('workStatus.startWork.pane');
  const sizeOf = ({ added, removed }: LineSum) => added + removed;
  const sorted = places.toSorted((one, other) => sizeOf(other) - sizeOf(one));
  const most = Math.max(1, ...sorted.slice(0, 1).map(sizeOf));
  const hidden = sorted.length - MOST_PLACES;
  if (sorted.length === 0) return null;
  return (
    <section data-testid="work-recent-changed">
      <h4 className={cn(HEADING_CLASS, 'flex items-center justify-between gap-4 tabular-nums')}>{title}{total ? <Lines sum={total} /> : null}</h4>
      <ul className="mt-1">
        {sorted.slice(0, MOST_PLACES).map((place) => (
          <li key={place.key} className="grid h-7 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-4">
            <span title={place.name} className="truncate text-body leading-body text-[color:var(--color-text-secondary)]">{place.name}</span>
            <span aria-hidden className="flex h-2"><span className="min-w-1 rounded-micro bg-[color:var(--color-text-tertiary)]" style={{ width: `${(sizeOf(place) / most) * 100}%` }} /></span>
          </li>
        ))}
      </ul>
      {hidden > 0 ? <p className="mt-1 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{t('rest', { count: hidden })}</p> : null}
    </section>
  );
}

export interface TaskCardProps {
  name: string;
  task: StartedTask;
  changes: TaskChangesRead | null;
  end: TaskEnd | undefined;
  /** What Git says is left in its worktree; `null` where it did not say. */
  left: LeftTree | null;
  baseBranch: string;
  titleOf: TitleOf;
  onOpen: () => void;
  nowMs: number;
}

/** A task that Atlas started. */
export function TaskCard({ name, task, changes, end, left, baseBranch, titleOf, onOpen, nowMs }: TaskCardProps) {
  const t = useTranslations('workStatus.startWork');
  const ofLeft = useTranslations('workStatus.left');
  const read = changes?.kind === 'read' ? changes : null;
  const parts = read ? arrange(read, null).parts : [];
  const placeName = usePlaceName(parts.map(({ of }) => of), titleOf);
  const state = left?.left ?? null;
  const says = read?.landed === 'whole' && !read.uncommitted ? t('pane.landed')
    : state === null || state.is === 'nothing' ? null
      : state.is === 'checking' ? ofLeft('says.checking') : ofLeft(`says.${state.is}`, { count: state.count, base: baseBranch });
  return (
    <Card name={name} asked={task.title === name ? null : task.title} act={<Act says={t(canGoOn(task) ? 'continue' : 'start.open')} onPress={onOpen} />} foot={<><BranchName name={task.branch} />{says ? <span>{says}</span> : null}</>}>
      {end ? <Checks checks={end.checks} changes={changes} /> : null}
      {end ? <Came end={end} titleOf={titleOf} nowMs={nowMs} /> : null}
      {read ? <ChangedPlaces title={t(read.total.extent === 'whole' ? 'pane.total' : 'pane.atLeast', { count: read.total.files })} total={read.total} places={parts.map((part) => ({ key: part.key, name: placeName(part.of), added: part.added, removed: part.removed }))} /> : null}
    </Card>
  );
}

const asPlace = (place: TicketPlace): PlaceOf => (place.kind === 'path' ? { kind: 'folder', folder: place.path } : { kind: 'concept', concept: place.concept, note: place.concept });

/** A ticket, whoever worked on it. */
export function TicketCard({ place, work, isBusy, titleOf, onGoOn }: { place: string | null; work: Extract<RecentWork, { is: 'ticket' }>; isBusy: boolean; titleOf: TitleOf; onGoOn: () => void }) {
  const t = useTranslations('workStatus.startWork');
  const { value } = useOpenTicket(place, work.number, null);
  const ticket = value?.kind === 'open' ? value.ticket : null;
  const changes = ticket?.changes.kind === 'read' ? ticket.changes : null;
  const changed = (changes?.places ?? []).filter(({ files }) => files.length > 0).map(({ of, files }) => ({ of: of.kind === 'scope' ? asPlace(of.place) : of.place, added: files.reduce((sum, { lines }) => sum + (lines?.added ?? 0), 0), removed: files.reduce((sum, { lines }) => sum + (lines?.removed ?? 0), 0) }));
  const placeName = usePlaceName(changed.map(({ of }) => of), titleOf);
  const plainLines = (lines: readonly { text: string }[]): ReportLine[] => lines.map(({ text }) => ({ text, names: [] }));
  const hasLanded = work.branch === null && ticket?.row.state === 'merged';
  return (
    <Card
      name={work.title}
      asked={ticket && ticket.asked.trim() !== work.title ? ticket.asked : null}
      act={work.points > 0 ? <Act says={t('continue')} isBusy={isBusy} onPress={onGoOn} /> : null}
      foot={<><span>{t('start.ticket', { ticket: work.number })}</span>{ticket?.row.branch ? <BranchName name={ticket.row.branch} /> : null}{hasLanded ? <span>{t('pane.landed')}</span> : null}</>}
    >
      {ticket ? <SaidLines title={t('came.section.did')} lines={plainLines(ticket.did)} titleOf={titleOf} /> : null}
      {ticket ? <SaidLines title={t('start.openPoints')} lines={plainLines(ticket.left.filter(({ settled }) => settled === null))} isOpen titleOf={titleOf} /> : null}
      {changes ? <ChangedPlaces title={t('pane.total', { count: changes.total })} total={null} places={changed.map(({ of, added, removed }, index) => ({ key: String(index), name: placeName(of), added, removed }))} /> : null}
    </Card>
  );
}

/** A branch that no task and no ticket tells anything of. */
export function BranchCard({ work, commits, isBusy, onGoOn }: { work: Extract<RecentWork, { is: 'branch' }>; commits: readonly string[]; isBusy: boolean; onGoOn: () => void }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <Card name={work.branch} isCode asked={null} act={<Act says={t('continue')} isBusy={isBusy} onPress={onGoOn} />} foot={null}>
      {commits.length > 0 ? <CommitLines title={t('start.goOnCommits', { count: Math.max(work.commits ?? 0, commits.length) })} commits={commits} /> : null}
    </Card>
  );
}

const CommitLines = ({ title, commits }: { title: string; commits: readonly string[] }) => (
  <section data-testid="work-recent-commits">
    <h4 className={cn(HEADING_CLASS, 'tabular-nums')}>{title}</h4>
    <ul className="mt-1.5 grid gap-1.5 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
      {commits.slice(0, MOST_COMMITS).map((subject, index) => <li key={index} title={subject} dir="auto" className="truncate">{subject}</li>)}
    </ul>
  </section>
);
