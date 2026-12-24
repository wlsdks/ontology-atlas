import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useOpenFolderManifest } from '@/entities/vault-session';
import { useFileConcepts } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { RUN_CLOCK_SPAN_S, stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import type { MapOfRepository, StepTrailState } from '../../model/monitor-view';
import type { FieldPointing } from './field/field-pointing';
import { fitPath } from './fit-words';
import { UNOWNED_COLOUR, type ListRow } from './list-layout';
import { firstFiles, heldInPlace, openedFiles, openedSteps, type OpenedFile, type OpenedStep } from './opened-facts';
import type { RowForm } from './SessionRow';
import { sessionColour } from '../bar/session-colour';
import { RunningBar } from './StateWord';
import { StepLine } from './StepLine';
import { useAgeWords } from './use-age';
import { useFrozen } from './use-frozen';
import { stepsKnownFromMs } from '../../model/steps-known';

const LINE_CLASS = 'flex h-5.5 min-w-0 items-center gap-2.5';
const TIME_CLASS = 'flex-none tabular-nums text-[color:var(--color-text-tertiary)]';
const MORE_CLASS =
  'flex h-6 items-center rounded-chip tabular-nums text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
/** Past the text edge: a step's time and duration, and a file's mark and age. */
const STEP_SIDES_PX = 110;
const FILE_SIDES_PX = 70;
const TEXT_INSET_PX = 58;
/** Files shown under one session alone, and under one of several. */
const FILES_SHOWN = { alone: 10, among: 8 };
const STEPS_SHOWN = { alone: 8, among: 5 };

const clockTime = (atMs: number) => new Date(atMs).toTimeString().slice(0, 8);

function Part({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-2">
      <div className="flex h-5 items-center justify-between gap-3">
        <h3 className="font-normal text-[color:var(--color-text-tertiary)]">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A file's mark, as in the field: a square is not committed, a dot was read. */
const FileMark = ({ uncommitted, colour }: { uncommitted: boolean; colour: string }) => (
  <span aria-hidden className="flex w-1.75 flex-none justify-center">
    <i className={uncommitted ? 'size-1.75' : 'size-1.5 rounded-full'} style={{ background: colour }} />
  </span>
);

export interface OpenedSessionProps {
  row: ListRow;
  form: RowForm;
  nowMs: number;
  /** No other session is listed. */
  alone: boolean;
  held: boolean;
  scrolled: boolean;
  activity: WorktreeActivity | null;
  /** The folder the uncommitted files are named from. */
  worktreePath: string | null;
  trail: StepTrailState;
  pointing: FieldPointing;
  map: MapOfRepository;
  /** The names of the sessions whose folder this one shares. */
  sharedWith: readonly string[];
  /** Rises when its commits were asked for from its card. */
  commitsAsked: number;
}

/** An opened session under its row: its newest steps and files, each list opening to all 15 minutes, its commits, and what else is known. */
export function OpenedSession({ row, form, nowMs, alone, held, scrolled, activity, worktreePath, trail, pointing, map, sharedWith, commitsAsked }: OpenedSessionProps) {
  const t = useTranslations('workStatus');
  const { agent, hue } = row;
  const width = form.list.width - TEXT_INSET_PX;
  const colour = agent.sharesWith.length > 0 ? UNOWNED_COLOUR : sessionColour(hue);
  const commits = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (commitsAsked > 0) commits.current?.scrollIntoView({ block: 'nearest' });
  }, [commitsAsked]);
  const ownCommits = activity?.onBase ? [] : (activity?.commits ?? []);
  const about = [
    agent.tool !== 'atlas' ? t(`tool.${agent.tool}`) : agent.hosted ? t('tool.hosted', { agent: t(`tool.${agent.hosted}`) }) : t('tool.acp'),
    agent.pid !== null ? `pid ${agent.pid}` : null,
    agent.model,
    agent.contextTokens !== null ? t('side.context', { tokens: agent.contextTokens }) : null,
  ].filter(Boolean);
  // A list held in place starts again when the read it is drawn from first answers.
  return (
    <div data-testid="monitor-opened" className="motion-swap-in pb-3 pl-9.5 pr-3 text-label leading-label">
      <Steps key={`steps:${trail.status}`} row={row} room={Math.floor((width - STEP_SIDES_PX) / form.advance.label)} shown={alone ? STEPS_SHOWN.alone : STEPS_SHOWN.among} nowMs={nowMs} held={held} scrolled={scrolled} trail={trail} />
      <Files key={`files:${trail.status}:${activity !== null}`} row={row} room={Math.floor((width - FILE_SIDES_PX) / form.advance.label)} shown={alone ? FILES_SHOWN.alone : FILES_SHOWN.among} nowMs={nowMs} held={held} activity={activity} worktreePath={worktreePath} trail={trail} pointing={pointing} colour={colour} map={map} />
      {agent.background.length > 0 ? (
        <Part title={t('side.jobs')}>
          {agent.background.map(({ step }, index) => (
            <div key={index} className={LINE_CLASS}>
              <span className={cn(TIME_CLASS, 'w-12.5')}>{clockTime(step.startedAtMs)}</span>
              <span className="min-w-0 flex-1"><StepLine step={step} room={Math.floor((width - STEP_SIDES_PX) / form.advance.label)} ink="secondary" /></span>
              <RunningBar hue={hue} small />
            </div>
          ))}
        </Part>
      ) : null}
      {ownCommits.length > 0 ? (
        <div ref={commits} data-testid="monitor-commits">
          <Part title={t('panel.commitsTitle')}>
            {ownCommits.map(commit => (
              <div key={commit.hash} className={LINE_CLASS} title={commit.subject}>
                <code className={cn(TIME_CLASS, 'w-12.5 font-mono')}>{commit.hash.slice(0, 7)}</code>
                <span className="min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]">{commit.subject}</span>
              </div>
            ))}
          </Part>
        </div>
      ) : null}
      <p className="mt-2 text-[color:var(--color-text-tertiary)]">{about.join(' · ')}</p>
      {sharedWith.length > 0 ? <p className="mt-1 text-[color:var(--color-text-tertiary)]">{t('row.shares', { who: sharedWith.join(', ') })}</p> : null}
    </div>
  );
}

function Steps({ row, room, shown, nowMs, held, scrolled, trail }: { row: ListRow; room: number; shown: number; nowMs: number; held: boolean; scrolled: boolean; trail: StepTrailState }) {
  const t = useTranslations('workStatus');
  const words = useAgeWords();
  const [all, setAll] = useState(false);
  const { agent, hue } = row;
  const latest = openedSteps(agent, trail);
  // New steps would push the rows below while the list is short of them, or the text being read while scrolled.
  const frozen = scrolled || (held && (all || latest.length < shown));
  const [kept, take] = useFrozen(latest, frozen);
  const steps = heldInPlace<OpenedStep>(kept, latest);
  const newest = kept[0]?.step.startedAtMs ?? -Infinity;
  const waiting = latest.filter(each => each.step.startedAtMs > newest).length;
  if (steps.length === 0) return null;
  const knownMs = stepsKnownFromMs([row], trail.hands, nowMs - RUN_CLOCK_SPAN_S * 1000);
  return (
    <Part
      title={t('side.steps')}
      aside={waiting > 0 ? (
        <button type="button" data-testid="monitor-new-steps" onClick={take} className={cn(MORE_CLASS, 'text-[color:var(--color-text-primary)]')}>{t('list.newSteps', { count: waiting })}</button>
      ) : !all && steps.length > shown ? (
        <button type="button" data-testid="monitor-more-steps" onClick={() => setAll(true)} className={MORE_CLASS}>{t('resources.rest', { count: steps.length - shown })}</button>
      ) : null}
    >
      {(all ? steps : steps.slice(0, shown)).map(({ key, step }) => {
        const tookMs = step.endedAtMs === null ? null : step.endedAtMs - step.startedAtMs;
        return (
          <div key={key} data-testid="monitor-opened-step" className={LINE_CLASS}>
            <span className={cn(TIME_CLASS, 'w-12.5')}>{clockTime(step.startedAtMs)}</span>
            <span className="min-w-0 flex-1"><StepLine step={step} room={room} ink="secondary" /></span>
            {step.failed ? <span aria-hidden className="flex-none text-[color:var(--workshop-act-text)]">{t('row.stepFailed')}</span>
              : tookMs === null ? <RunningBar hue={hue} small />
                : tookMs >= 1000 ? <span className={TIME_CLASS}>{words(stepAgeOf(0, tookMs, 'active').text)}</span> : null}
          </div>
        );
      })}
      {all && knownMs !== null ? (
        <p className="mt-1 text-[color:var(--color-text-tertiary)]">{t('field.knownFrom', { time: clockTime(knownMs).slice(0, 5) })}</p>
      ) : null}
    </Part>
  );
}

function Files({ row, room, shown, nowMs, held, activity, worktreePath, trail, pointing, colour, map }: { row: ListRow; room: number; shown: number; nowMs: number; held: boolean; activity: WorktreeActivity | null; worktreePath: string | null; trail: StepTrailState; pointing: FieldPointing; colour: string; map: MapOfRepository }) {
  const t = useTranslations('workStatus');
  const words = useAgeWords();
  const [all, setAll] = useState(false);
  const latest = openedFiles(row.agent, activity, trail);
  const pointed = useSyncExternalStore(pointing.subscribe, pointing.read);
  const marked = pointed.marked?.session === row.key ? pointed.marked.path : null;
  const first = firstFiles(latest, shown);
  // A file pressed in the field is shown in the list, however far down it stands.
  const isBeyond = marked !== null && !first.some(file => file.path === marked) && [...latest.uncommitted, ...latest.read].some(file => file.path === marked);
  if (isBeyond && !all) setAll(true);
  const now = all ? [...latest.uncommitted, ...latest.read] : first;
  const [kept] = useFrozen(now, held);
  const files = heldInPlace<OpenedFile>(kept, [...latest.uncommitted, ...latest.read]);
  const uncommittedCount = latest.uncommittedCount ?? latest.uncommitted.length;
  const rest = uncommittedCount + latest.read.length - files.length;
  if (files.length === 0) return null;
  return (
    <section aria-label={t('side.files')} className="mt-2.5">
      <div className="flex h-5 items-center gap-3.5 tabular-nums text-[color:var(--color-text-tertiary)]">
        {uncommittedCount > 0 ? <span className="flex items-center gap-1.5"><FileMark uncommitted colour={colour} />{t('field.changed')} {uncommittedCount}</span> : null}
        {latest.read.length > 0 ? <span className="flex items-center gap-1.5"><FileMark uncommitted={false} colour={sessionColour(row.hue)} />{t('field.read')} {latest.read.length}</span> : null}
      </div>
      <ul>
        {files.map(file => (
          <li key={file.key} data-testid="monitor-opened-file" data-file={file.path}>
            <FileButton file={file} isMarked={file.path === marked} session={row.key} pointing={pointing}>
              <FileMark uncommitted={file.uncommitted} colour={file.uncommitted ? colour : sessionColour(row.hue)} />
              <code className="min-w-0 flex-1 truncate font-mono text-[color:var(--color-text-secondary)]">{fitPath(file.path, room)}</code>
              {file.atMs !== null ? <span className={TIME_CLASS}>{t('age.ago', { age: words(stepAgeOf(file.atMs, nowMs, 'active').text) })}</span> : null}
            </FileButton>
          </li>
        ))}
      </ul>
      {rest > 0 ? (
        all ? <p className="flex h-6 items-center pl-3.75 text-[color:var(--color-text-tertiary)]">{t('field.moreFiles', { count: rest })}</p>
          : <button type="button" data-testid="monitor-more-files" onClick={() => setAll(true)} className={cn(MORE_CLASS, 'ml-3.75')}>{t('resources.rest', { count: rest })}</button>
      ) : null}
      {map === 'same' ? <ConceptsOf files={latest.uncommitted} worktreePath={worktreePath} /> : null}
    </section>
  );
}

/** A listed file: a press marks it here and rings its dot in the field, and again lets it go. */
function FileButton({ file, isMarked, session, pointing, children }: { file: OpenedFile; isMarked: boolean; session: string; pointing: FieldPointing; children: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isMarked) button.current?.scrollIntoView({ block: 'nearest' });
  }, [isMarked]);
  return (
    <button
      ref={button}
      type="button"
      aria-pressed={isMarked}
      title={file.path}
      onClick={() => pointing.mark(isMarked ? null : { session, path: file.path })}
      onFocus={() => pointing.focus(file.path)}
      onBlur={() => pointing.focus(null)}
      className={cn(
        LINE_CLASS,
        '-mx-1.5 w-[calc(100%+12px)] gap-2 rounded-chip px-1.5 text-left hover:bg-[color:var(--color-overlay-2)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
        isMarked && 'bg-[color:var(--color-overlay-3)]',
      )}
    >
      {children}
    </button>
  );
}

/** The concepts of the open map that cite the files not committed yet, each with how many. */
function ConceptsOf({ files, worktreePath }: { files: readonly OpenedFile[]; worktreePath: string | null }) {
  const t = useTranslations('workStatus.row');
  const { docs } = useOpenFolderManifest();
  const key = files.map(file => file.path).join('\0');
  const paths = useMemo(() => (key ? key.split('\0') : []), [key]);
  const answers = useFileConcepts(paths, worktreePath, null);
  const concepts = useMemo(() => {
    const titles = new Map(docs.map(doc => [doc.slug, doc.title || doc.slug]));
    const count = new Map<string, number>();
    for (const answer of answers?.values() ?? []) {
      if (answer.kind !== 'touches') continue;
      for (const { note, reason } of answer.marks) if (reason.kind === 'path') count.set(note, (count.get(note) ?? 0) + 1);
    }
    return [...count].map(([slug, cited]) => ({ slug, title: titles.get(slug) ?? slug, cited })).sort((a, b) => b.cited - a.cited);
  }, [answers, docs]);
  if (concepts.length === 0) return null;
  return (
    <ul data-testid="monitor-opened-concepts" className="mt-1.5">
      {concepts.map(concept => (
        <li key={concept.slug} className={LINE_CLASS}>
          <span className="min-w-0 flex-1 truncate text-[color:var(--color-text-primary)]">{concept.title}</span>
          <span className={TIME_CLASS}>{t('uncommitted', { count: concept.cited })}</span>
        </li>
      ))}
    </ul>
  );
}
