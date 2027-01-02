import { createPortal } from 'react-dom';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { declaresAny, heldList, type HarnessExperiments } from '@/features/harness-report';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { cn } from '@/shared/lib/cn';
import { isExternalHttpUrl } from '@/shared/lib/desktop-shell/tauri-external-link';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import type { ExperimentRecord, ExperimentRecords, ExperimentText, RecordNotRead, Verdict } from '@/shared/lib/project-source/tauri-harness-experiments';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { Button, controlClass, EmptyState, InfoHint, RowButton, Select } from '@/shared/ui';
import { StateDot } from '@/shared/ui/measure';
import { EXCERPT_ROWS, HARNESS_ROWS, HarnessFileText, HarnessInspector, HarnessListPane, HarnessPanes, InspectorLayout, type ContextFile } from '@/widgets/harness-setup';

import { recordsTesting, subjectOptions } from '../../lib/experiments-list';
import { HarnessNoAnswerYet } from '../HarnessNoAnswerYet';

/** The app's anti-flash delay: a first read that ends sooner shows no words of its own. */
const READING_REVEAL_MS = 400;
/** Enough to name the usual one or two; the count says the rest. */
const NAMED_NOT_READ_MAX = 3;
/** Tested names a row shows before `+N more`. */
const ROW_SUBJECTS_MAX = 3;
const ALL = '\u0000all';

const PROSE = 'max-w-[var(--measure-prose)] text-pretty text-body text-[color:var(--color-text-secondary)]';
const TITLE = 'flex items-center gap-2 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
const QUIET = 'text-pretty text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]';
const HEADING = 'text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]';
const LINK = controlClass({ shape: 'link', tone: 'accent', className: 'text-label text-left [overflow-wrap:anywhere]' });

type T = ReturnType<typeof useTranslations<'harnessExperiments'>>;

function verdictText(verdict: Verdict, t: T): string {
  switch (verdict.kind) {
    case 'adopted':
      return t('verdict.adopted');
    case 'rejected':
      return t('verdict.rejected');
    case 'inconclusive':
      return t('verdict.inconclusive');
    case 'fixed':
      return t('verdict.fixed');
    case 'none':
      return t('verdict.none');
    case 'unknown':
      return t('verdict.unknown', { value: verdict.value });
  }
}

/** Turns true once `waiting` has lasted `READING_REVEAL_MS`. */
function useRevealed(waiting: boolean): boolean {
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = holdFor(() => setRevealed(true), READING_REVEAL_MS);
    return () => {
      timer();
      setRevealed(false);
    };
  }, [waiting]);
  return revealed;
}

/** The declared records not read, on the line Harness names skipped files on, and how many past the newest 2,000. */
function NotReadLine({ list, t }: { list: ExperimentRecords; t: T }) {
  const th = useTranslations('harness');
  const reason = ({ reason: why, value }: RecordNotRead) => {
    switch (why) {
      case 'unparsed':
        return t('reason.unparsed');
      case 'noDate':
        return t('reason.noDate');
      case 'newerFormat':
        return t('reason.newerFormat', { value: value ?? '' });
      case 'tooLarge':
        return t('reason.tooLarge');
    }
  };
  const named = list.notRead.slice(0, NAMED_NOT_READ_MAX).map((entry) => `${entry.file} (${reason(entry)})`);
  const unnamed = list.notRead.length - named.length;
  if (unnamed > 0) named.push(th('skipped.more', { count: unnamed }));
  return (
    <div data-testid="harness-experiments-skipped" className="flex flex-col gap-1 empty:hidden">
      {list.notRead.length > 0 ? (
        <p className={QUIET}>
          {th('skipped.count', { count: list.notRead.length })}: {named.join(' · ')}
        </p>
      ) : null}
      {list.inTheCloud > 0 ? <p className={QUIET}>{t('inTheCloud', { count: list.inTheCloud })}</p> : null}
      {list.moreNotRead > 0 ? <p className={QUIET}>{t('capped', { count: list.moreNotRead })}</p> : null}
    </div>
  );
}

function RecordRow({ record, subject, active, onSelect, t }: { record: ExperimentRecord; subject: string | undefined; active: boolean; onSelect: () => void; t: T }) {
  /* The filtered subject leads, so it is never behind "+N more". */
  const ordered = subject === undefined ? record.subjects : [...record.subjects.filter((name) => name === subject), ...record.subjects.filter((name) => name !== subject)];
  const shown = ordered.slice(0, ROW_SUBJECTS_MAX);
  const more = record.subjects.length - shown.length;
  const facts = [record.date, verdictText(record.verdict, t)];
  if (record.followedUp) facts.push(t('followUp.row', { date: record.followedUp }));
  return (
    <li className="border-b border-[color:var(--color-border-soft)]">
      <RowButton
        size="lg"
        active={active}
        hoverSurface="lift"
        aria-current={active ? 'true' : undefined}
        data-testid="harness-experiments-row"
        data-shows-row=""
        data-file={record.file}
        className="items-start"
        onClick={onSelect}
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={cn('text-body [overflow-wrap:anywhere]', active ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
            {record.title}
          </span>
          <span className="text-label tabular-nums text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{facts.join(' · ')}</span>
          {shown.length > 0 ? (
            <span className={QUIET}>
              {shown.join(', ')}
              {more > 0 ? ` ${t('row.more', { count: more })}` : null}
            </span>
          ) : null}
        </span>
      </RowButton>
    </li>
  );
}

function Section({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section data-testid={testId} className="flex min-w-0 flex-col gap-1.5">
      <h3 className={HEADING}>{title}</h3>
      {children}
    </section>
  );
}

/** Other records by file name, each selecting its record. */
function RecordLinks({ files, onSelect, testId }: { files: readonly string[]; onSelect: (file: string) => void; testId: string }) {
  return (
    <ul className="flex flex-col items-start gap-1">
      {files.map((file) => (
        <li key={file}>
          <button type="button" data-testid={testId} className={cn(LINK, 'font-mono')} onClick={() => onSelect(file)}>
            {file}
          </button>
        </li>
      ))}
    </ul>
  );
}

interface DetailProps {
  record: ExperimentRecord;
  readFiles: ReadonlySet<string>;
  readText: ((file: string) => Promise<ExperimentText>) | null;
  titleId: string;
  onSelect: (file: string) => void;
  contextFiles: (subject: string) => readonly ContextFile[];
  onOpenInContext: (key: string) => void;
  t: T;
}

/**
 * The selected record: its numbers as written, what it tested and where Context lists that file, its
 * links, Follow-up lines, what it cites and what cites it, and its text. Text is shown, never acted on:
 * there is no Ask an agent here.
 */
function ExperimentDetail({ record, readFiles, readText, titleId, onSelect, contextFiles, onOpenInContext, t }: DetailProps) {
  const th = useTranslations('harness');
  const metricsId = useId();
  const [text, setText] = useState<ExperimentText | null>(null);
  const [textFailed, setTextFailed] = useState<string | null>(null);
  const [allMetrics, setAllMetrics] = useState(false);
  useEffect(() => {
    if (!readText) return undefined;
    let cancelled = false;
    readText(record.file).then(
      (answer) => {
        if (!cancelled) setText(answer);
      },
      (error: unknown) => {
        if (!cancelled) setTextFailed(failureCodeOf(error) ?? 'unreadable');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [readText, record.file]);

  const path = `docs/experiments/${record.file}`;
  const tested = record.subjects.map((subject) => ({ subject, files: contextFiles(subject) }));
  const linked = tested.some((entry) => entry.files.length > 0);
  const metricsFold = record.metrics.length > EXCERPT_ROWS;
  const metrics = metricsFold && !allMetrics ? record.metrics.slice(0, EXCERPT_ROWS) : record.metrics;
  return (
    <InspectorLayout
      data-testid="harness-experiments-detail"
      data-file={record.file}
      head={
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
            {record.title}
          </h2>
          <p className="text-label tabular-nums text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">
            {record.date} · <span data-testid="harness-experiments-verdict">{verdictText(record.verdict, t)}</span>
          </p>
        </div>
      }
      bodyClassName="gap-5"
    >
      {text && text.followUps.length > 0 ? (
        <Section title={t('followUp.heading')} testId="harness-experiments-follow-up">
          {text.followUps.map((followUp) => (
            <div key={followUp.line} className="flex flex-col items-start gap-1">
              <blockquote className="rounded-card bg-[color:var(--color-overlay-2)] px-3.5 py-2.5 text-pretty text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
                {followUp.line}
              </blockquote>
              {followUp.target === null ? null : readFiles.has(followUp.target) ? (
                <button type="button" data-testid="harness-experiments-follow-up-open" className={LINK} onClick={() => onSelect(followUp.target!)}>
                  {t('followUp.open', { file: followUp.target })}
                </button>
              ) : (
                <p data-testid="harness-experiments-follow-up-missing" className={QUIET}>
                  {t('followUp.missing', { file: followUp.target })}
                </p>
              )}
            </div>
          ))}
        </Section>
      ) : null}
      <Section title={t('detail.metrics')} testId="harness-experiments-metrics">
        {record.metrics.length === 0 ? (
          <p className={QUIET}>{t('detail.metricsNone')}</p>
        ) : (
          <div className="flex flex-col items-start gap-1">
            <dl id={metricsId} className="flex w-full flex-col divide-y divide-[color:var(--color-overlay-1)]">
              {metrics.map((metric) => (
                <div key={metric.name} data-number={metric.number} className="flex items-baseline justify-between gap-3 py-1">
                  <dt className="min-w-0 font-mono text-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{metric.name}</dt>
                  <dd className="shrink-0 text-right text-body tabular-nums text-[color:var(--color-text-primary)]">
                    {metric.written}
                    {metric.number ? null : (
                      <span className="text-label text-[color:var(--color-text-tertiary)]">
                        {metric.written ? ' · ' : null}
                        {t('detail.metricNotNumber')}
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            {metricsFold ? (
              <Button
                variant="ghost"
                size="sm"
                data-testid="harness-experiments-metrics-toggle"
                aria-expanded={allMetrics}
                aria-controls={metricsId}
                onClick={() => setAllMetrics(!allMetrics)}
              >
                {allMetrics ? th('checks.showFewer') : th('checks.showAll', { count: record.metrics.length })}
              </Button>
            ) : null}
          </div>
        )}
      </Section>
      {tested.length > 0 ? (
        <Section title={t('detail.subjects')} testId="harness-experiments-subjects">
          <ul className="flex flex-col gap-1.5">
            {tested.map(({ subject, files }) => (
              <li key={subject} className="flex flex-col items-start gap-0.5">
                <span className="text-body text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{subject}</span>
                {files.map((file) => (
                  <button key={file.key} type="button" data-testid="harness-experiments-open-context" className={LINK} onClick={() => onOpenInContext(file.key)}>
                    {t('detail.subjectOpen', { file: file.path })}
                  </button>
                ))}
              </li>
            ))}
          </ul>
          {linked ? <p className={QUIET}>{t('detail.subjectNote', { date: record.date })}</p> : null}
        </Section>
      ) : null}
      {record.links.length > 0 ? (
        <Section title={t('detail.links')} testId="harness-experiments-links">
          <ul className="flex flex-col items-start gap-1">
            {record.links.map((link) => (
              <li key={link} className="max-w-full">
                {isExternalHttpUrl(link) ? (
                  <a href={link.trim()} target="_blank" rel="noreferrer noopener" className={LINK}>
                    {link}
                  </a>
                ) : (
                  <span className="font-mono text-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{link}</span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {record.cites.length > 0 ? (
        <Section title={t('cites')} testId="harness-experiments-cites">
          <RecordLinks files={record.cites} onSelect={onSelect} testId="harness-experiments-cite" />
        </Section>
      ) : null}
      {record.citedBy.length > 0 ? (
        <Section title={t('citedBy')} testId="harness-experiments-cited-by">
          <RecordLinks files={record.citedBy} onSelect={onSelect} testId="harness-experiments-cited" />
        </Section>
      ) : null}
      {text ? <HarnessFileText path={path} text={text.text} /> : null}
      {textFailed !== null ? (
        <p data-testid="harness-experiments-text-failed" className={QUIET}>
          {th('skipped.count', { count: 1 })}: {path} ({failureWords(textFailed, th) ?? th('skipped.reason.unreadable')})
        </p>
      ) : null}
    </InspectorLayout>
  );
}

/** The skipped line's words for a file or folder that did not come, or `null` for a code it has none for. */
function failureWords(code: string, th: ReturnType<typeof useTranslations<'harness'>>): string | null {
  switch (code) {
    case 'harness-file-too-large':
      return th('skipped.reason.tooLarge');
    case 'harness-not-text':
      return th('skipped.reason.notText');
    case 'harness-path-changed':
      return th('skipped.reason.changed');
    case 'harness-path-link':
      return th('skipped.reason.link');
    case 'harness-path-in-the-cloud':
      return th('skipped.reason.inTheCloud');
    case 'harness-read-failed':
    case 'harness-source-unavailable':
      return th('skipped.reason.unreadable');
    default:
      return null;
  }
}

export interface HarnessExperimentsViewProps {
  /** In the title bar: where the press that brings the list stands on a narrow page. */
  listSeat: HTMLElement | null;
  /** The open folder's path: the chosen record waits there for the person's return. */
  vaultRoot: string | null;
  experiments: HarnessExperiments;
  /** The Tested filter, as `?subject=` holds it. */
  subject: string | undefined;
  onSubject: (subject: string | undefined) => void;
  /** The files Context lists under a tested name. */
  contextFiles: (subject: string) => readonly ContextFile[];
  onOpenInContext: (key: string) => void;
  onRetry: () => void;
}

/**
 * Experiments: the records in the connected repository's `docs/experiments`, newest first, with the
 * selected one in the inspector. Atlas reads the files and changes none; numbers and verdicts are
 * shown as written, never summed or judged. A failed read keeps the last list under a line saying so.
 */
export function HarnessExperimentsView({ vaultRoot, experiments, subject, onSubject, contextFiles, onOpenInContext, onRetry, listSeat }: HarnessExperimentsViewProps) {
  const t = useTranslations('harnessExperiments');
  const th = useTranslations('harness');
  const format = useFormatter();
  // The list stands first: what is open here was chosen by the page, not by the person.
  const folded = useFoldedList(false, HARNESS_ROWS, { readsUnchosen: true });
  const idPrefix = useId();
  const { state, readText } = experiments;
  const held = heldList(state);
  const reading = useRevealed(state.status === 'reading' && held === null);
  const [chosen, setChosen] = useArrivalMemory<string | null>(vaultRoot && `${vaultRoot}:harness-experiment`, null);
  const titleId = `${idPrefix}-title`;
  const detailTitleId = `${idPrefix}-record`;

  if (held === null) {
    return (
      <HarnessPanes columns="single">
        <HarnessListPane>
          {state.status === 'failed' ? (
            <div data-testid="harness-experiments-failed" className="flex flex-col items-start gap-3">
              <p className={cn(PROSE, '[overflow-wrap:anywhere]')}>{t('error.none', { reason: failureWords(state.code ?? '', th) ?? state.reason })}</p>
              <Button variant="outline" size="sm" data-testid="harness-experiments-retry" onClick={onRetry}>
                {th('retry')}
              </Button>
            </div>
          ) : (
            <>
              <p role="status" data-testid="harness-experiments-reading" className="text-body text-[color:var(--color-text-secondary)]">
                {reading ? <StateDot tone="live">{t('reading')}</StateDot> : null}
              </p>
              {state.status === 'reading' ? <HarnessNoAnswerYet progress={null} folder={null} onRetry={onRetry} /> : null}
            </>
          )}
        </HarnessListPane>
      </HarnessPanes>
    );
  }

  const { list } = held;
  const records = list.records;
  const filtered = recordsTesting(records, subject);
  const selected = filtered.find((record) => record.file === chosen) ?? filtered[0] ?? null;
  const readFiles = new Set(records.map((record) => record.file));
  const options = subjectOptions(records);
  if (subject !== undefined && !options.some((option) => option.subject === subject)) options.push({ subject, count: 0 });
  const select = (file: string) => {
    if (subject !== undefined && !filtered.some((record) => record.file === file)) onSubject(undefined);
    setChosen(file);
  };

  const kept =
    state.status === 'failed' ? (
      <p role="status" data-testid="harness-experiments-error-kept" className={cn(PROSE, '[overflow-wrap:anywhere] text-[color:var(--color-status-warning)]')}>
        {t('error.kept', { reason: failureWords(state.code ?? '', th) ?? state.reason, time: format.dateTime(new Date(held.readAtMs), { hour: 'numeric', minute: '2-digit' }) })}
      </p>
    ) : null;

  if (!declaresAny(list)) {
    return (
      <HarnessPanes columns="single">
        <HarnessListPane data-testid="harness-experiments-empty">
          {kept}
          <EmptyState title={t('empty.title')} titleAs="h2" description={<span className="block max-w-[var(--measure-prose)]">{t('empty.body')}</span>} />
        </HarnessListPane>
      </HarnessPanes>
    );
  }

  return (
    <section data-testid="harness-experiments" aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col">
      {listSeat && selected ? createPortal(<PageListButton list={folded} controls={`${idPrefix}-list`} name="experiments" count={filtered.length} />, listSeat) : null}
      <HarnessPanes columns={selected ? 'inspector' : 'single'} list={folded}>
        <HarnessListPane id={`${idPrefix}-list`} className="gap-6" scrollKey={vaultRoot && `${vaultRoot}:experiments`}>
          <div className="flex flex-col gap-4">
            <header className="flex flex-col gap-1.5">
              <h2 id={titleId} data-testid="harness-experiments-title" className={TITLE}>
                {t('title', { count: records.length })}
                <InfoHint label={th('info.label')} align="left">
                  <p className="text-label text-[color:var(--color-text-secondary)]">{t('about')}</p>
                </InfoHint>
              </h2>
              <p className={PROSE}>{t('lead')}</p>
            </header>
            {kept}
            <NotReadLine list={list} t={t} />
          </div>
          {records.length > 0 ? (
            <div className="flex min-w-0 flex-col gap-3">
              {options.length > 0 ? (
                <span data-testid="harness-experiments-filter" className="inline-flex items-center gap-1 text-label text-[color:var(--color-text-tertiary)]">
                  <span aria-hidden>{t('filter.label')}</span>
                  <Select
                    quiet
                    size="sm"
                    ariaLabel={t('filter.label')}
                    value={subject ?? ALL}
                    options={[
                      { value: ALL, label: t('filter.all') },
                      ...options.map((option) => ({ value: option.subject, label: t('filter.option', { subject: option.subject, count: option.count }) })),
                    ]}
                    onChange={(next) => onSubject(next === ALL ? undefined : next)}
                  />
                </span>
              ) : null}
              {filtered.length === 0 && subject !== undefined ? (
                <div data-testid="harness-experiments-filter-none" className="flex flex-col items-start gap-2">
                  <p className={PROSE}>{t('filter.none', { subject })}</p>
                  <button type="button" className={LINK} onClick={() => onSubject(undefined)}>
                    {t('filter.all')}
                  </button>
                </div>
              ) : (
                <ul aria-labelledby={titleId} data-testid="harness-experiments-list" className="flex flex-col border-t border-[color:var(--color-border-soft)]">
                  {filtered.map((record) => (
                    <RecordRow key={record.file} record={record} subject={subject} active={record.file === selected?.file} onSelect={() => setChosen(record.file)} t={t} />
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </HarnessListPane>
        {selected ? (
          <HarnessInspector aria-labelledby={detailTitleId} data-testid="harness-experiments-pane">
            <ExperimentDetail
              key={`${selected.file}:${held.readAtMs}`}
              record={selected}
              readFiles={readFiles}
              readText={readText}
              titleId={detailTitleId}
              onSelect={select}
              contextFiles={contextFiles}
              onOpenInContext={onOpenInContext}
              t={t}
            />
          </HarnessInspector>
        ) : null}
      </HarnessPanes>
    </section>
  );
}
