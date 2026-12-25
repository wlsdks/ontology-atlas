import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { AGENT_TOOL_LABELS } from '@/entities/agent-files';
import { AGENT_CLIENTS, type AgentClientId } from '@/entities/vault-session';
import {
  alignLinesQuadratic,
  differsOnlyInvisibly,
  visibleLines,
  type AlignedLine,
  type AlignedRow,
} from '@/shared/lib/align-lines';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import { excerptWindow, ExcerptFooter, FILL_ROWS_MAX, useRowsInView, WholeTextDialog } from './HarnessExcerpt';
import type { TranslateFn } from './harness-setup-item';

const MARKED_TEXT = 'text-[color:var(--color-text-primary)]';
const MARKED_ROW = 'bg-[color:var(--color-indigo-accent-a12)]';
const MARK_INK = 'text-[color:var(--color-indigo-accent)]';
const PLAIN_TEXT = 'text-[color:var(--color-text-secondary)]';

function LegacyFile({
  path,
  lines,
  other,
  tool,
  otherTool,
  showVendorMark,
  whole = false,
  fill = false,
  named = false,
  t,
}: {
  path: string;
  lines: string[];
  other: ReadonlySet<string> | null;
  tool: AgentClientId | null;
  otherTool: AgentClientId | null;
  showVendorMark: boolean;
  whole?: boolean;
  /** Draws as many lines as the height it is given holds, and counts those under it. */
  fill?: boolean;
  /** Whatever stands above already names the file by this path. */
  named?: boolean;
  t: TranslateFn;
}) {
  const drawn = whole ? { start: 0, end: lines.length } : fill ? { start: 0, end: Math.min(lines.length, FILL_ROWS_MAX) } : excerptWindow(lines.length);
  const preRef = useRef<HTMLPreElement>(null);
  const inView = useRowsInView(preRef, fill ? drawn.end : null);
  const window = fill ? { start: 0, end: inView } : drawn;
  const lacking = other ? lines.filter((line) => !other.has(line)).length : 0;
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', fill && 'min-h-0 flex-1')}>
      {tool && otherTool ? (
        <SideHeader
          tool={tool}
          path={path}
          label={
            lacking > 0
              ? t('driftSideLacks', { count: lacking, other: AGENT_TOOL_LABELS[otherTool] })
              : t('driftSideShared', { other: AGENT_TOOL_LABELS[otherTool] })
          }
          stacked={false}
          pinned={false}
          showVendorMark={showVendorMark}
        />
      ) : named ? null : (
        <p className="shrink-0 truncate font-mono text-label text-[color:var(--color-text-tertiary)]" title={path}>
          {path}
        </p>
      )}
      <pre
        ref={preRef}
        role="group"
        aria-label={path}
        className={cn(
          'mt-1 whitespace-pre-wrap rounded-chip bg-[color:var(--color-overlay-1)] py-3 font-mono text-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]',
          /* A long line wraps: half a rule is a different rule. Filling, a file line is shown once it
             stands whole in the height given, so the count under it is of lines read to their end. */
          fill ? 'min-h-0 shrink overflow-hidden' : 'flex-1',
        )}
      >
        {lines.slice(drawn.start, drawn.end).map((line, offset) => {
          const only = other !== null && !other.has(line);
          /* A row past the last whole one keeps its place for measuring and is not shown or read. */
          const past = offset > 0 && drawn.start + offset >= window.end;
          return (
            <span
              key={drawn.start + offset}
              aria-hidden={past || undefined}
              data-harness-drift-line={only ? 'only-here' : undefined}
              className={cn('block px-3', only && MARKED_ROW, only && MARKED_TEXT, past && 'invisible')}
            >
              {line === '' ? '\u00a0' : line}
            </span>
          );
        })}
      </pre>
      {whole ? null : (
        <ExcerptFooter
          window={window}
          total={lines.length}
          title={path}
          renderWhole={() => (
            <LegacyFile path={path} lines={lines} other={other} tool={null} otherTool={null} showVendorMark={false} whole named t={t} />
          )}
          t={t}
        />
      )}
    </div>
  );
}

function Cell({ line, marked, divided }: { line: AlignedLine | null; marked: boolean; divided: boolean }) {
  const edge = divided && '@min-[40rem]/guide-detail:border-l @min-[40rem]/guide-detail:border-[color:var(--color-overlay-2)]';
  if (!line) {
    return (
      <div
        aria-hidden
        data-harness-drift-gap
        className={cn(
          'hidden bg-[repeating-linear-gradient(135deg,var(--color-overlay-2)_0_1px,transparent_1px_6px)]',
          '@min-[40rem]/guide-detail:block',
          edge,
        )}
      />
    );
  }
  return (
    <div
      className={cn(
        'grid grid-cols-[2.5rem_1ch_minmax(0,1fr)] gap-x-2 px-2 font-mono text-label',
        marked && MARKED_ROW,
        edge,
      )}
    >
      <span
        aria-hidden
        className={cn('select-none text-right tabular-nums', marked ? MARK_INK : 'text-[color:var(--color-text-tertiary)]')}
      >
        {line.no}
      </span>
      <span className={cn('select-none', MARK_INK)}>
        {marked ? '+' : ''}
      </span>
      <span
        data-harness-drift-line={marked ? 'only-here' : undefined}
        className={cn('whitespace-pre-wrap [overflow-wrap:anywhere]', marked ? MARKED_TEXT : PLAIN_TEXT)}
      >
        {line.text === '' ? '\u00a0' : line.text}
      </span>
    </div>
  );
}

function SideHeader({
  tool,
  path,
  label,
  stacked,
  pinned,
  showVendorMark,
}: {
  tool: AgentClientId;
  path: string;
  label: string;
  stacked: boolean;
  pinned: boolean;
  showVendorMark: boolean;
}) {
  const client = AGENT_CLIENTS.find((entry) => entry.id === tool);
  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-3 border-b border-[color:var(--color-overlay-2)] bg-[color:var(--color-panel)] px-3 py-2.5',
        stacked && 'border-t @min-[40rem]/guide-detail:border-t-0',
        pinned && '@min-[40rem]/guide-detail:sticky @min-[40rem]/guide-detail:top-0 @min-[40rem]/guide-detail:z-10',
      )}
    >
      {showVendorMark ? <VendorMark src={client?.icon ?? null} ink={client?.brandInk ?? null} /> : null}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
            {AGENT_TOOL_LABELS[tool]}
          </span>
          <span className="shrink-0 text-label text-[color:var(--color-text-secondary)]">{label}</span>
        </div>
        <p className="shrink-0 truncate font-mono text-label text-[color:var(--color-text-tertiary)]" title={path}>
          {path}
        </p>
      </div>
    </div>
  );
}

function AlignedDiff({
  paths,
  rows,
  current,
  showVendorMarks,
  whole = false,
  t,
}: {
  paths: readonly [string, string];
  rows: readonly AlignedRow[];
  current: boolean;
  showVendorMarks: boolean;
  whole?: boolean;
  t: TranslateFn;
}) {
  /* Opens on the first difference, one row of context above it. */
  const window = whole
    ? { start: 0, end: rows.length }
    : excerptWindow(rows.length, rows.findIndex((row) => row.kind !== 'same') - 1);
  const shown = rows.slice(window.start, window.end);
  const sides = [
    { path: paths[0], tool: 'claude-code' as const, other: 'codex' as const, cells: shown.map((row) => row.left) },
    { path: paths[1], tool: 'codex' as const, other: 'claude-code' as const, cells: shown.map((row) => row.right) },
  ];
  const title = `${paths[0]} · ${paths[1]}`;
  return (
    <>
    <div
      role="group"
      aria-label={title}
      data-testid={current && !whole ? 'harness-drift-diff' : undefined}
      style={{ '--drift-rows': `repeat(${shown.length + 1}, auto)` } as CSSProperties}
      className="mt-2 grid rounded-chip border border-[color:var(--color-overlay-2)] @min-[40rem]/guide-detail:grid-flow-col @min-[40rem]/guide-detail:grid-cols-2 @min-[40rem]/guide-detail:[grid-template-rows:var(--drift-rows)]"
    >
      {sides.map((side, index) => {
        const marked = shown.map((row, at) => row.kind !== 'same' && side.cells[at] !== null);
        const count = marked.filter(Boolean).length;
        const other = AGENT_TOOL_LABELS[side.other];
        return (
          <div key={side.path} className={cn('flex min-w-0 flex-col', '@min-[40rem]/guide-detail:contents')}>
            <SideHeader
              tool={side.tool}
              path={side.path}
              label={count > 0 ? t('driftSideMarked', { count, other }) : t('driftSideShared', { other })}
              stacked={index === 1}
              pinned={whole}
              showVendorMark={showVendorMarks}
            />
            {shown.map((row, at) => (
              <Cell key={window.start + at} line={side.cells[at]!} marked={marked[at]!} divided={index === 1} />
            ))}
          </div>
        );
      })}
    </div>
    {whole ? null : (
      <div className="mt-2">
        <ExcerptFooter
          window={window}
          total={rows.length}
          title={title}
          renderWhole={() => <AlignedDiff paths={paths} rows={rows} current={false} showVendorMarks={showVendorMarks} whole t={t} />}
          t={t}
        />
      </div>
    )}
    </>
  );
}

/**
 * `showVendorMarks={false}` keeps the tool names and leaves out each tool's logo, for a copy of the
 * screen shown outside the app, where third-party logos need their owners' permission.
 */
export function HarnessDriftDiff({
  paths,
  texts,
  current,
  showVendorMarks = true,
  whole = false,
  fill = false,
  named = false,
  t,
}: {
  paths: readonly string[];
  texts: readonly string[];
  current: boolean;
  showVendorMarks?: boolean;
  /** Every line, for a dialog: no excerpt window and no Show all under it. */
  whole?: boolean;
  /** One file's lines fill the height the inspector leaves them; a pair keeps its excerpt. */
  fill?: boolean;
  /** The inspector's head already names the one file by this path. */
  named?: boolean;
  t: TranslateFn;
}) {
  const twin = paths.length === 2;
  const first = texts[0] ?? '';
  const second = texts[1] ?? '';
  const aligned = useMemo(() => {
    if (!twin) return null;
    return alignLinesQuadratic(visibleLines(first), visibleLines(second));
  }, [twin, first, second]);
  const invisible = twin && differsOnlyInvisibly(first, second);
  const caption = invisible ? t('driftInvisibleOnly') : aligned ? t('driftLineMark') : t('driftLineMarkUnaligned');
  if (aligned) {
    return (
      <>
        <Caption>{caption}</Caption>
        <AlignedDiff paths={[paths[0]!, paths[1]!]} rows={aligned} current={current} showVendorMarks={showVendorMarks} whole={whole} t={t} />
      </>
    );
  }
  const lines = texts.map(visibleLines);
  const sets = twin ? lines.map((side) => new Set(side)) : null;
  const tools = ['claude-code', 'codex'] as const;
  return (
    <>
      {twin ? <Caption>{caption}</Caption> : null}
      <div
        className={cn(
          'mt-2 grid gap-3',
          twin && '@min-[40rem]/guide-detail:grid-cols-2',
          fill && !twin && 'flex flex-1 flex-col min-h-48',
        )}
        data-testid={current ? 'harness-drift-diff' : undefined}
      >
        {paths.map((path, side) => (
          <LegacyFile
            key={path}
            path={path}
            lines={lines[side]!}
            other={sets ? sets[1 - side]! : null}
            tool={twin ? tools[side]! : null}
            otherTool={twin ? tools[1 - side]! : null}
            showVendorMark={showVendorMarks}
            whole={whole}
            fill={fill && !twin && !whole}
            named={named && !twin}
            t={t}
          />
        ))}
      </div>
    </>
  );
}

function Caption({ children }: { children: string }) {
  return <p className="pb-1 text-label text-[color:var(--color-text-tertiary)]">{children}</p>;
}


/** A line one copy holds and the other lacks, with the tool whose copy holds it. */
interface OneSidedLine {
  tool: AgentClientId;
  no: number;
  text: string;
}

/** Inline lines a summary shows before "View both files side by side" takes over. */
const SUMMARY_LINES = 3;

const TWIN_TOOLS = ['claude-code', 'codex'] as const;

/**
 * Each copy's lines the other lacks, and how many lines differ: a changed line counts once. Lines
 * align when the files are small enough; past that, a line counts as one-sided when the other copy
 * has no line with its text.
 */
function oneSidedLines(first: string, second: string): { lines: OneSidedLine[]; count: number } {
  const left = visibleLines(first);
  const right = visibleLines(second);
  const rows = alignLinesQuadratic(left, right);
  if (rows) {
    const differing = rows.filter((row) => row.kind !== 'same');
    const lines = differing.flatMap((row) => [
      ...(row.left ? [{ tool: TWIN_TOOLS[0], ...row.left }] : []),
      ...(row.right ? [{ tool: TWIN_TOOLS[1], ...row.right }] : []),
    ]);
    return { lines, count: differing.length };
  }
  const rightSet = new Set(right);
  const leftSet = new Set(left);
  const lines = [
    ...left.flatMap((text, index) => (rightSet.has(text) ? [] : [{ tool: TWIN_TOOLS[0], no: index + 1, text }])),
    ...right.flatMap((text, index) => (leftSet.has(text) ? [] : [{ tool: TWIN_TOOLS[1], no: index + 1, text }])),
  ];
  return { lines, count: lines.length };
}

function parentFolder(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut < 0 ? path : path.slice(0, cut + 1);
}

/**
 * A skill or subagent whose other tool's copy differs: one neutral callout that says how much and
 * where the other copy is, the lines only one copy has, and the two files side by side or this
 * one whole, each in a dialog.
 */
export function HarnessDriftSummary({
  paths,
  texts,
  self,
  kind,
  showVendorMarks = true,
  t,
}: {
  paths: readonly [string, string];
  texts: readonly [string, string];
  /** Which of the two this detail is: 0 Claude Code's copy, 1 Codex's. */
  self: 0 | 1;
  kind: 'skill' | 'subagent';
  showVendorMarks?: boolean;
  t: TranslateFn;
}) {
  const [opened, setOpened] = useState<'both' | 'self' | null>(null);
  const { lines: oneSided, count } = useMemo(() => oneSidedLines(texts[0], texts[1]), [texts]);
  /* A blank line counts but is not drawn on its own: an empty box says nothing; the side-by-side shows it. */
  const lines = oneSided.filter((line) => line.text.trim() !== '');
  const invisible = differsOnlyInvisibly(texts[0], texts[1]);
  const other = AGENT_TOOL_LABELS[TWIN_TOOLS[1 - self]!];
  const code = (chunks: ReactNode) => <code className="font-mono text-label">{chunks}</code>;
  return (
    <div data-testid="harness-drift-summary" className="flex flex-col gap-3">
      <div data-harness-drift-callout className="rounded-card bg-[color:var(--color-overlay-1)] px-4 py-3 text-body">
        <p className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
          {invisible ? t('copyDiffers.invisible', { other }) : t('copyDiffers.title', { other, count })}
        </p>
        <p className="mt-0.5 text-pretty [overflow-wrap:anywhere] text-[color:var(--color-text-secondary)]">
          {t.rich(kind === 'skill' ? 'copyDiffers.skill' : 'copyDiffers.subagent', { path: parentFolder(paths[1 - self]!), code })}
        </p>
        {invisible ? <p className="mt-1 text-pretty text-label text-[color:var(--color-text-tertiary)]">{t('driftInvisibleOnly')}</p> : null}
      </div>
      {lines.slice(0, SUMMARY_LINES).map((line) => (
        <figure key={`${line.tool}:${line.no}`} data-harness-drift-line="only-here" className="flex flex-col gap-1.5">
          <figcaption className="text-label text-[color:var(--color-text-tertiary)]">
            {t('copyDiffers.onlyHere', { tool: AGENT_TOOL_LABELS[line.tool], line: line.no })}
          </figcaption>
          <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-card bg-[color:var(--color-overlay-1)] px-4 py-3 font-mono text-label text-[color:var(--color-text-primary)]">
            {line.text}
          </pre>
        </figure>
      ))}
      {lines.length > SUMMARY_LINES ? (
        <p className="text-label text-[color:var(--color-text-tertiary)]">{t('copyDiffers.more', { count: lines.length - SUMMARY_LINES })}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" data-testid="harness-drift-both" onClick={() => setOpened('both')}>
          {t('copyDiffers.sideBySide')}
        </Button>
        <Button variant="outline" size="sm" data-testid="harness-drift-self" onClick={() => setOpened('self')}>
          {t('copyDiffers.wholeFile')}
        </Button>
      </div>
      <WholeTextDialog
        open={opened === 'both'}
        onClose={() => setOpened(null)}
        title={`${paths[0]} · ${paths[1]}`}
        testId="harness-drift-both-dialog"
        t={t}
      >
        {() => <HarnessDriftDiff paths={paths} texts={texts} current={false} showVendorMarks={showVendorMarks} whole t={t} />}
      </WholeTextDialog>
      <WholeTextDialog open={opened === 'self'} onClose={() => setOpened(null)} title={paths[self]!} testId="harness-drift-self-dialog" t={t}>
        {() => <HarnessDriftDiff paths={[paths[self]!]} texts={[texts[self]!]} current={false} showVendorMarks={showVendorMarks} whole t={t} />}
      </WholeTextDialog>
    </div>
  );
}
