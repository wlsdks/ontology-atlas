import { useContext } from 'react';
import { useTranslations } from 'use-intl';

import type { Report, Section, TaskEnd } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';

import { shortNamesOf } from '../../../model/work/file-names';
import { listedPathOf, piecesOf } from '../came/said-pieces';
import { SaidText } from '../came/SaidText';
import { useHeadWords, useWentOnWords } from '../came/use-came-words';
import { headOf, laterEndOf, qualifiersOf } from '../came/what-came';
import { TaskInTalkContext } from './task-in-talk';

/** What nobody checked and what was left out come first: they are what the person may have to do. */
const IN_ORDER = ['notChecked', 'leftOut', 'decided'] as const;

/** What Atlas knows of the end that the words of the agent do not say. */
export function EndLines({ end, isNewest }: { end: TaskEnd; isNewest: boolean }) {
  const t = useTranslations('workStatus.startWork.came');
  const { isBack, isWorking, nowMs } = useContext(TaskInTalkContext);
  const head = headOf(end.came);
  const [headWords, wentOnWords] = [useHeadWords(head, nowMs), useWentOnWords(laterEndOf(end.came), nowMs)];
  // A turn that follows shows by itself that the agent went on.
  const lines = qualifiersOf(end.came, end.report).filter((line) => isNewest || line !== 'went-on').map((line) => (line === 'went-on' ? (isWorking ? t('line.works-on') : wentOnWords) : t(`line.${line}`)));
  // An agent that was closed says nothing of it, and its turn only stands still.
  const all = head.is === 'left' && !isBack ? [headWords, ...lines] : lines;
  if (all.length === 0) return null;
  return <div data-testid="talk-end-lines" className="text-body leading-body text-[color:var(--color-text-secondary)]">{all.map((line) => <p key={line}>{line}</p>)}</div>;
}

function useSaid(report: Report) {
  const { files } = useContext(TaskInTalkContext);
  const piecesIn = (section: Section) => (section.kind === 'told' ? section.lines.map(({ text, names }) => piecesOf(text, names)) : []);
  const sections = IN_ORDER.map((name) => ({ name, said: report[name].kind, lines: piecesIn(report[name]) })).filter(({ name, said }) => said !== 'said-none' && !(name === 'decided' && said === 'not-said'));
  const paths = sections.flatMap(({ lines }) => lines.flat()).flatMap((piece) => (piece.kind === 'file' ? [listedPathOf(piece.path, files.listed) ?? piece.path] : []));
  return { sections, files: { ...files, nameOf: shortNamesOf(paths) } };
}

/** What the agent says its work leaves open, under its answer. */
export function LeftOpen({ report, end, isNewest }: { report: Report; /** Of the report that the last end was told with. */ end: TaskEnd | null; isNewest: boolean }) {
  const t = useTranslations('workStatus.startWork.came');
  const { titleOf } = useContext(TaskInTalkContext);
  const { sections, files } = useSaid(report);
  const isNothingMissing = report.notChecked.kind === 'said-none' && report.leftOut.kind === 'said-none';
  return (
    <div data-testid="talk-left-open" className="mt-5 grid select-text gap-2 break-keep border-t border-[color:var(--color-divider)] pt-4 wrap-anywhere">
      {end ? <EndLines end={end} isNewest={isNewest} /> : report.whole === 'no' ? <p data-testid="talk-end-lines" className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('line.cut')}</p> : null}
      {isNothingMissing ? <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('row.nothing-missing')}</p> : null}
      {sections.length === 0 ? null : (
        <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-3">
          {sections.map(({ name, said, lines }) => {
            const isQuiet = name === 'decided' || said === 'not-said';
            return (
              <div key={name} data-testid="talk-left-open-section" data-section={name} className="col-span-2 grid grid-cols-subgrid items-baseline">
                <dt className={cn('text-body leading-body', isQuiet ? 'text-[color:var(--color-text-tertiary)]' : 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]')}>{t(`section.${name}`)}</dt>
                {said === 'not-said' ? <dd className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('notSaid')}</dd> : (
                  <dd className={cn('text-body-lg leading-body-lg', name === 'decided' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]')}>
                    <ul className={cn('grid gap-1.5', lines.length > 1 && 'list-disc pl-4.5 marker:text-[color:var(--color-text-quaternary)]')}>
                      {lines.map((pieces, at) => <li key={at} dir="auto" className={lines.length > 1 ? 'pl-0.5' : undefined}><SaidText pieces={pieces} files={files} titleOf={titleOf} /></li>)}
                    </ul>
                  </dd>
                )}
              </div>
            );
          })}
        </dl>
      )}
    </div>
  );
}
