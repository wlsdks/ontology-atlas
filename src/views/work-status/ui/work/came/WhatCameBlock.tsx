import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, ChevronUp } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { Report, SettledAs, TaskEnd } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { IconButton } from '@/shared/ui';

import { shortNamesOf } from '../../../model/work/file-names';
import { FOCUS_CLASS, RAISED_CLASS } from '../work-classes';
import { blocksOfWords, listedPathOf, piecesOf, piecesOfWords, type SaidPiece } from './said-pieces';
import { plain, SaidText, type NamedFiles } from './SaidText';
import { useHeadWords, useWentOnWords } from './use-came-words';
import { useReadInSight } from './use-read-in-sight';
import { countOf, headOf, laterEndOf, qualifiersOf, sectionsOf, type CameHead, type SectionName } from './what-came';

const MOST_LINES = 4;

export interface WhatCameBlockProps {
  end: TaskEnd;
  /** An agent runs in the task again. */
  isBack?: boolean;
  /** That agent is at a turn now. */
  isWorking?: boolean;
  /** The conversation beside it shows the agent's last words, so the same words begin folded here. */
  isSaidBeside?: boolean;
  /** Whose words they are. */
  nowMs: number;
  /** The files that can be opened from the words. */
  files: Omit<NamedFiles, 'nameOf'>;
  titleOf: (concept: string) => string;
  /** `id` is of the end that was shown. */
  onSettle: (id: string, as: SettledAs) => void;
}

/** How a task's agent came to rest and what it said then: what was left out and what nobody checked before what was done. */
export function WhatCameBlock(props: WhatCameBlockProps) {
  // Another end opens anew and has to stand for its own second, whatever was done with the one before.
  return <OneEnd key={props.end.came.id} {...props} />;
}

function OneEnd({ end: { came, report: asked }, isBack = false, isWorking = false, isSaidBeside = false, nowMs, files, titleOf, onSettle }: WhatCameBlockProps) {
  const t = useTranslations('workStatus.startWork.came');
  const { id, told } = came;
  const lines = qualifiersOf(came, asked);
  const isRepeated = isSaidBeside && told.kind === 'words';
  const [pressed, setPressed] = useState<boolean | null>(null);
  const isOpen = pressed ?? (came.settled !== 'put-away' && !isRepeated);
  const [isRead, setIsRead] = useState(came.settled !== 'not');
  useReadInSight((isOpen || isRepeated) && !isRead, () => {
    setIsRead(true);
    onSettle(id, 'read');
  });
  const press = () => {
    setPressed(!isOpen);
    setIsRead(true);
    if (isOpen && came.settled !== 'put-away') onSettle(id, 'put-away');
  };
  const ended = headOf(came);
  const head: CameHead = isBack && ended.is === 'left' ? { is: 'worked-on', atMs: ended.atMs } : ended;
  const headWords = useHeadWords(head, nowMs);
  const wentOnWords = useWentOnWords(laterEndOf(came), nowMs);
  const hasMore = lines.length > 0 || told.kind !== 'nothing';
  return (
    <section data-testid="work-came" data-how={head.is} aria-label={headWords} className={cn('flex min-h-11 shrink flex-col rounded-panel', RAISED_CLASS)}>
      <div className="flex h-11 flex-none items-center gap-2 pl-4 pr-2 text-body leading-body">
        <p className="flex min-w-0 flex-1 items-baseline gap-2">
          <span data-testid="work-came-how" className={cn('flex-none text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]', head.is === 'failed' ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-primary)]')}>{headWords}</span>
          {told.kind === 'nothing' ? null : <span className="truncate text-[color:var(--color-text-tertiary)]">{t(told.kind === 'report' ? 'report' : 'words')}</span>}
        </p>
        {hasMore ? (
          <IconButton size="sm" hoverInk="strong" hoverSurface="lift" data-testid="work-came-fold" label={t(isOpen ? 'putAway' : 'open')} aria-expanded={isOpen} onClick={press}>
            <ChevronUp size={14} aria-hidden className={cn('transition-transform motion-reduce:transition-none', !isOpen && 'rotate-180')} />
          </IconButton>
        ) : null}
      </div>
      {(isOpen && hasMore) || (isRepeated && lines.length > 0) ? (
        <Scroller>
          {/* What Atlas adds, such as that it did not finish, is said nowhere else: it stands while the words are folded. */}
          {lines.length > 0 ? <div data-testid="work-came-lines" className={cn('text-[color:var(--color-text-primary)]', isOpen && told.kind !== 'nothing' && 'pb-2.5')}>{lines.map((line) => <p key={line}>{line === 'went-on' ? (isWorking ? t('line.works-on') : wentOnWords) : t(`line.${line}`)}</p>)}</div> : null}
          {told.kind === 'report' ? <Sections report={told.report} files={files} titleOf={titleOf} /> : null}
          {isOpen && told.kind === 'words' ? <Words text={told.text} files={files} titleOf={titleOf} /> : null}
        </Scroller>
      ) : null}
    </section>
  );
}

/** What does not fit scrolls, and fades out below as long as more of it stands there. */
function Scroller({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const [canScroll, setCanScroll] = useState(false);
  useLayoutEffect(() => {
    const [outer, inner] = [box.current, content.current];
    if (!outer || !inner) return undefined;
    const measure = () => {
      setCanScroll(outer.scrollHeight > outer.clientHeight);
      setHasMoreBelow(outer.scrollHeight - outer.scrollTop - outer.clientHeight > 1);
    };
    const sizes = new ResizeObserver(measure);
    sizes.observe(outer);
    sizes.observe(inner);
    outer.addEventListener('scroll', measure, { passive: true });
    return () => {
      sizes.disconnect();
      outer.removeEventListener('scroll', measure);
    };
  }, []);
  return (
    <div ref={box} data-testid="work-came-text" tabIndex={canScroll ? 0 : undefined} className={cn('min-h-0 overflow-y-auto overscroll-contain', hasMoreBelow && '[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]', FOCUS_CLASS)}>
      <div ref={content} className="select-text break-keep px-4 pb-3.5 text-body leading-body wrap-anywhere">{children}</div>
    </div>
  );
}

type SaidProps = Pick<WhatCameBlockProps, 'files' | 'titleOf'>;

/** `files` with names that tell the paths of `pieces` apart. */
function withNames(files: SaidProps['files'], pieces: readonly SaidPiece[]): NamedFiles {
  const paths = pieces.flatMap((piece) => (piece.kind === 'file' ? [listedPathOf(piece.path, files.listed) ?? piece.path] : []));
  return { ...files, nameOf: shortNamesOf(paths) };
}

function Words({ text, files, titleOf }: SaidProps & { text: string }) {
  const blocks = blocksOfWords(text).map(({ kind, text: said }) => ({ code: kind === 'code' ? said : null, pieces: kind === 'code' ? [] : piecesOfWords(said, files.listed) }));
  const named = withNames(files, blocks.flatMap(({ pieces }) => pieces));
  return <div className="grid gap-2 text-[color:var(--color-text-secondary)]">{blocks.map(({ code, pieces }, index) => (
    code !== null
      ? <pre key={index} className="whitespace-pre-wrap font-terminal text-code leading-code [font-variant-ligatures:none]">{plain(code)}</pre>
      : <p key={index} dir="auto" className="whitespace-pre-line"><SaidText pieces={pieces} files={named} titleOf={titleOf} /></p>
  ))}</div>;
}

const isQuiet = (name: SectionName) => name === 'decided' || name === 'did';

function Sections({ report, files, titleOf }: SaidProps & { report: Report }) {
  const t = useTranslations('workStatus.startWork.came');
  const sections = sectionsOf(report).map(({ name, section }) => ({ name, section, count: countOf(section, report), lines: section.kind === 'told' ? section.lines.map(({ text, names }) => piecesOf(text, names)) : [] }));
  const named = withNames(files, sections.flatMap(({ lines }) => lines.flat()));
  return sections.map(({ name, section, count, lines }, index) => {
    const list = <SaidLines lines={lines} hasCount={count !== null} files={named} titleOf={titleOf} isQuiet={isQuiet(name)} />;
    if (name === 'did' && section.kind === 'told') return <Did key={name} count={count}>{list}</Did>;
    const before = sections[index - 1];
    return (
      <div key={name} data-testid="work-came-section" data-section={name} className={cn(before && (before.section.kind === 'told' || section.kind === 'told' ? 'mt-3' : 'mt-1'))}>
        <h3 className="flex flex-wrap gap-x-2 font-[var(--font-weight-emphasis)]">
          <span className={isQuiet(name) ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]'}>{t(`section.${name}`)}</span>
          {section.kind === 'not-said' ? <span className="font-normal text-[color:var(--color-text-secondary)]">{t('notSaid')}</span> : null}
          {section.kind === 'said-none' ? <span className="font-normal text-[color:var(--color-text-tertiary)]">{t('saidNone')}</span> : null}
          {count === null ? null : <span className="font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>}
        </h3>
        {section.kind === 'told' ? list : null}
      </div>
    );
  });
}

/** What was done is what the files below show, so it waits for a press. */
function Did({ count, children }: { count: number | null; children: ReactNode }) {
  const t = useTranslations('workStatus.startWork.came.section');
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div data-testid="work-came-section" data-section="did" className="mt-2">
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className={cn('-mx-4 flex h-7 w-[calc(100%+2rem)] items-center gap-2 px-4 text-left text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
        <ChevronRight size={10} strokeWidth={3} aria-hidden className={cn('flex-none text-[color:var(--color-text-tertiary)] transition-transform motion-reduce:transition-none', isOpen && 'rotate-90')} />
        <span>{t('did')}{count === null ? null : <span className="tabular-nums"> {count}</span>}</span>
      </button>
      {isOpen ? children : null}
    </div>
  );
}

function SaidLines({ lines, hasCount, files, titleOf, isQuiet }: { lines: readonly SaidPiece[][]; hasCount: boolean; files: NamedFiles; titleOf: SaidProps['titleOf']; isQuiet: boolean }) {
  const t = useTranslations('workStatus.startWork.came');
  const [isWhole, setIsWhole] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const shown = isWhole ? lines : lines.slice(0, MOST_LINES);
  const hidden = lines.length - shown.length;
  const showWhole = () => {
    setIsWhole(true);
    // The button that was pressed goes.
    list.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <ul ref={list} tabIndex={-1} className={cn('mt-0.5 grid gap-1 outline-hidden', isQuiet ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]')}>
        {shown.map((pieces, index) => (
          <li key={index} data-testid="work-came-line" dir="auto" className="relative pl-3 before:absolute before:left-px before:top-2.25 before:h-px before:w-1 before:bg-[color:var(--color-text-tertiary)]">
            <SaidText pieces={pieces} files={files} titleOf={titleOf} />
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <button type="button" data-testid="work-came-more" onClick={showWhole} className={cn('mt-1 block rounded-micro pl-3 text-left tabular-nums text-[color:var(--color-text-tertiary)] transition-colors hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>{hasCount ? t('more', { count: hidden }) : t('moreUncounted')}</button>
      ) : null}
    </>
  );
}
