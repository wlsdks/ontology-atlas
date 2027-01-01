import { useMemo, type ReactNode } from 'react';
import type { useTranslations } from 'use-intl';

import { AGENT_TOOL_LABELS, guideCitation, type AgentTool, type HarnessReport } from '@/entities/agent-files';

import { HarnessDriftDiff, HarnessDriftSummary } from './HarnessDriftDiff';
import { badgeClass } from '@/shared/ui/badge-class';
import { controlClass } from '@/shared/ui/control-class';
import { cn } from '@/shared/lib/cn';
import { quotedLine } from '@/shared/lib/agent-request/data-block';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { Button } from '@/shared/ui';

import { causeChain } from '../lib/cause-chain';
import type { ContextFile, TestedSubject } from '../lib/context-files-named';
import { fixRequestOf, type FixRequest } from '../lib/fix-request';
import { configPreview } from '../lib/config-preview';
import { readWhen } from '../lib/read-when';
import { projectedPart, readableProjection } from '../lib/projected-file';
import type { ClaudeAgentsRead, SetupItem, SetupProblem } from '../model/harness-setup';
import { HarnessCauseChain } from './HarnessCauseChain';
import { Breakable, BREAKABLE } from './Breakable';
import { HarnessConfigPreview } from './HarnessConfigPreview';
import { FileSheet, type RenderDocument } from './FileSheet';
import { InspectorLayout } from './harness-panes';
import { formatBytes } from './harness-setup-format';

export const WARNING_BADGE =
  'border border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-amber-source-a12)] text-[color:var(--color-amber-source-a90)]';

export const NEUTRAL_BADGE = 'border border-[color:var(--color-border-soft)] text-[color:var(--color-text-tertiary)]';

const FACT_LABEL = 'text-label text-[color:var(--color-text-quaternary)]';

export type TranslateFn = ReturnType<typeof useTranslations<'harness'>>;

/** Context's way to Experiments: the subjects records test a file by, and opening one there. */
export interface ExperimentLinks {
  subjectsOf: (file: Pick<ContextFile, 'key' | 'path'>) => readonly TestedSubject[];
  open: (subject: string) => void;
}

/* An in-app destination, so no `↗`, and no trailing arrow (forbidden.md). */
const EXPERIMENTS_LINK = controlClass({ shape: 'link', tone: 'accent', className: 'text-body text-left [overflow-wrap:anywhere]' });

/** One link per spelling records test the file by; each only counts the records naming it. */
function TestedBy({ tested, open, t }: { tested: readonly TestedSubject[]; open: (subject: string) => void; t: TranslateFn }) {
  return (
    <ul className="flex flex-col items-start gap-1">
      {tested.map(({ subject, count }) => (
        <li key={subject} className="min-h-5">
          <button
            type="button"
            data-testid="harness-context-experiments"
            data-subject={subject}
            className={EXPERIMENTS_LINK}
            aria-label={t('detailExperimentsOpen', { subject, count })}
            onClick={() => open(subject)}
          >
            {t('detailExperimentsTested', { subject, count })}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 @min-[26rem]/guide-detail:grid-cols-[6.5rem_minmax(0,1fr)] @min-[26rem]/guide-detail:gap-4">
      <dt className={cn(FACT_LABEL, '@min-[26rem]/guide-detail:pt-px')}>{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function ReadBy({ tools, ruleId, t }: { tools: readonly AgentTool[]; ruleId: string | null; t: TranslateFn }) {
  return (
    <ul className="flex flex-col gap-1">
      {tools.map((tool) => {
        const citation = ruleId ? guideCitation(ruleId, tool) : null;
        const condition = citation?.condition
          ? citation.condition === 'coding-agent'
            ? t('conditionCodingAgent')
            : t('conditionSettingsContext')
          : null;
        return (
          <li key={tool} className="flex min-h-5 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-body text-[color:var(--color-text-primary)]">{AGENT_TOOL_LABELS[tool]}</span>
            {condition ? <span className="text-label text-[color:var(--color-text-quaternary)]">{condition}</span> : null}
            {citation ? (
              /* ↗ prefixes an external destination; a WKWebView has no status bar to show it. */
              <a
                href={citation.source}
                target="_blank"
                rel="noreferrer"
                title={citation.source}
                aria-label={t('toolsSourceFor', { tool: AGENT_TOOL_LABELS[tool], host: new URL(citation.source).host })}
                className={controlClass({
                  shape: 'link',
                  hoverInk: 'secondary',
                  className: 'text-label text-[color:var(--color-text-quaternary)] underline decoration-dotted underline-offset-2',
                })}
              >
                <span aria-hidden data-external-link-marker>↗</span>
                {t('toolsSource')}
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function CodexShare({ report, t }: { report: HarnessReport; t: TranslateFn }) {
  const cap = report.analysis.checks.codexSizeCap;
  if (cap.worstCaseBytes === null) return null;
  const over = cap.status === 'drift';
  return (
    <p className={cn('text-label tabular-nums', over ? 'text-[color:var(--color-amber-source-a90)]' : 'text-[color:var(--color-text-tertiary)]')}>
      {t('capMergedValue', { used: formatBytes(cap.worstCaseBytes), cap: formatBytes(cap.capBytes) })}
      {over ? ` · ${t('capOver')}` : ''}
    </p>
  );
}

interface StatusTag {
  key: 'missing' | 'empty' | 'wired' | 'approval' | 'always' | 'path' | 'allow' | 'ask' | 'deny' | 'copy' | ClaudeAgentsRead | 'unwired';
  warning: boolean;
}

/** Deny first: what a person reads first is what is refused outright. */
const PERMISSION_LISTS = ['deny', 'ask', 'allow'] as const;

const PERMISSION_LABEL = Object.freeze({
  allow: 'permissionAllow',
  ask: 'permissionAsk',
  deny: 'permissionDeny',
} as const);

/**
 * Every status the item carries, in reading order; a warning is something that fails. A command
 * that runs no script file carries none: it is shown as written, not judged.
 */
export function statusTags(item: SetupItem): StatusTag[] {
  const tags: StatusTag[] = [];
  if (item.hookStatus === 'missing') tags.push({ key: 'missing', warning: true });
  if (item.hookStatus === 'empty') tags.push({ key: 'empty', warning: true });
  if (item.hookStatus === 'wired') tags.push({ key: 'wired', warning: false });
  if (item.approvalGate) tags.push({ key: 'approval', warning: false });
  const loading = item.loading ?? (item.readAtStart && !item.claudeReadsAs ? 'always' : undefined);
  if (loading) tags.push({ key: loading, warning: false });
  for (const list of PERMISSION_LISTS) {
    if (item.permissionCounts?.[list]) tags.push({ key: list, warning: false });
  }
  if (item.differsFrom) tags.push({ key: 'copy', warning: false });
  if (item.claudeReadsAs) tags.push({ key: item.claudeReadsAs, warning: false });
  if (item.unwired) tags.push({ key: 'unwired', warning: false });
  return tags;
}

export function tagText(tag: StatusTag, item: SetupItem, t: TranslateFn): { text: string; hint?: string } {
  switch (tag.key) {
    case 'missing':
      return { text: t('hookMissing'), hint: t(`withoutScript.${item.withoutScript ?? 'fails'}`) };
    case 'empty':
      return { text: t('hookEmpty'), hint: t('hookEmptyHint') };
    case 'wired':
      return { text: t('hookWired'), hint: t('hookWiredHint') };
    case 'approval':
      return { text: t('hookApprovalGate'), hint: t('hookApprovalGateHint') };
    case 'always':
      return { text: t('loadingAlways') };
    case 'path':
      return { text: t('loadingPath') };
    case 'allow':
    case 'ask':
    case 'deny':
      return { text: t(PERMISSION_LABEL[tag.key], { count: item.permissionCounts?.[tag.key] ?? 0 }) };
    case 'copy':
      return { text: t(item.differsFrom === 'codex' ? 'differsFromCodex' : 'differsFromClaude') };
    case 'import':
      return { text: t('importedByClaudeMd') };
    case 'no-claude-md':
      return { text: t(item.readAtStart ? 'loadingAlways' : 'loadingFolder'), hint: t('readWithoutClaudeMdHint') };
    case 'unwired':
      return { text: t('hookUnwired') };
  }
}

export function ItemStatus({
  item,
  oneLine = false,
  warnings = true,
  omit,
  t,
}: {
  item: SetupItem;
  oneLine?: boolean;
  /** Off where a sentence beside the tags already states the warning. */
  warnings?: boolean;
  /** Statuses the detail already says in a sentence or a callout. */
  omit?: ReadonlySet<StatusTag['key']>;
  t: TranslateFn;
}) {
  const tags = statusTags(item).filter((tag) => (warnings || !tag.warning) && !omit?.has(tag.key));
  if (tags.length === 0) return null;
  return (
    <span className={cn('flex items-center gap-1.5', oneLine ? 'min-w-0 flex-nowrap' : 'flex-wrap')}>
      {tags.map((tag) => {
        const { text } = tagText(tag, item, t);
        return (
          <span
            key={tag.key}
            data-harness-status={tag.key}
            className={badgeClass({ shape: 'tag', className: cn('whitespace-nowrap', tag.warning ? WARNING_BADGE : NEUTRAL_BADGE) })}
          >
            {text}
          </span>
        );
      })}
    </span>
  );
}

/** What each status means, as text a person can read without hovering. */
export function StatusHints({ item, t }: { item: SetupItem; t: TranslateFn }) {
  const hints = statusTags(item).flatMap((tag) => tagText(tag, item, t).hint ?? []);
  if (hints.length === 0) return null;
  return (
    <ul data-harness-status-hints className="mt-1.5 flex flex-col gap-1">
      {hints.map((hint) => (
        <li key={hint} className="text-pretty text-label text-[color:var(--color-text-tertiary)]">
          {hint}
        </li>
      ))}
    </ul>
  );
}

function copyTarget(path: string): string {
  const anchor = path.indexOf('#');
  return anchor < 0 ? path : path.slice(0, anchor);
}

export function fixRequestText(request: FixRequest, t: TranslateFn): string {
  return request.kind === 'hook-missing'
    ? t('loop.askAgentHookMissing', { script: quotedLine(request.script), config: quotedLine(request.config), event: request.event, line: quotedLine(request.line) })
    : t('loop.askAgentCodexCap', { path: quotedLine(request.path), size: formatBytes(request.bytes) });
}

export function AskForFix({ fix, onAskAgent, t }: { fix: FixRequest | null; onAskAgent: ((prompt: string) => void) | null; t: TranslateFn }) {
  if (fix === null || onAskAgent === null) return null;
  return (
    <Button variant="outline" size="sm" data-testid="harness-ask-agent" onClick={() => onAskAgent(fixRequestText(fix, t))}>
      {t('loop.askAgent')}
    </Button>
  );
}

/** The fix request leads when there is one; copying the path then steps back to a quiet button. */
function DetailActions({
  path,
  label,
  tools,
  fix,
  onAskAgent,
  t,
}: {
  path: string;
  label: string;
  tools: readonly AgentTool[];
  fix: FixRequest | null;
  onAskAgent: ((prompt: string) => void) | null;
  t: TranslateFn;
}) {
  const { state, copy } = useCopyFeedback();
  const asks = fix !== null && onAskAgent !== null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <AskForFix fix={fix} onAskAgent={onAskAgent} t={t} />
      <Button variant={asks ? 'ghost' : 'outline'} size="sm" data-testid="harness-copy-path" onClick={() => void copy(path)}>
        {state === 'copied' ? t('loop.copied') : state === 'failed' ? t('loop.copyFailed') : label}
      </Button>
      {tools.length > 0 ? (
        <span className="text-label text-[color:var(--color-text-quaternary)]">
          {t('loop.readBy', { tools: tools.map((tool) => AGENT_TOOL_LABELS[tool]).join(', ') })}
        </span>
      ) : null}
    </div>
  );
}

export function consequenceOf(item: SetupItem, problem: SetupProblem | null, t: TranslateFn): string | null {
  if (!problem) return null;
  return problem.kind === 'hook-missing'
    ? t(`withoutScript.${item.withoutScript ?? 'fails'}`)
    : t('problemCodexCap', { size: formatBytes(problem.bytes) });
}

/**
 * A file detail's title: the file's own name, the item's name where its path points inside a file,
 * or a skill's folder name, since every skill's entry file is `SKILL.md`.
 */
function fileTitle(item: SetupItem, skill: boolean): string {
  if (item.path.includes('#')) return item.label;
  const parts = item.path.split('/');
  return (skill ? parts.at(-2) : undefined) ?? parts.at(-1) ?? item.path;
}

/**
 * What a tool reads of a skill: its description, as a plain quote, always; its `SKILL.md`, in full,
 * when it uses the skill. The folder's whole size is a secondary fact, since scripts beside it run
 * rather than being read.
 */
function SkillRead({ item, largestIn, t }: { item: SetupItem; largestIn: string | null; t: TranslateFn }) {
  return (
    <div data-harness-skill-read className="-mt-1 flex flex-col gap-1.5">
      {item.description ? (
        <blockquote
          data-harness-skill-description
          className="text-pretty rounded-card bg-[color:var(--color-overlay-2)] px-3.5 py-2.5 text-body text-[color:var(--color-text-secondary)]"
        >
          {item.description}
        </blockquote>
      ) : null}
      {item.bytes !== null ? (
        <p className="text-label tabular-nums text-[color:var(--color-text-tertiary)]">
          {t('skillReadOnUse', { size: formatBytes(item.bytes) })}
          {largestIn ? ` · ${t('sizeLargest', { group: largestIn })}` : ''}
        </p>
      ) : null}
      {item.folderBytes !== undefined ? (
        <p data-harness-skill-folder className="text-label tabular-nums text-[color:var(--color-text-quaternary)]">
          {t('skillFolderSize', { size: formatBytes(item.folderBytes) })}
        </p>
      ) : null}
    </div>
  );
}

/** Said by the first sentence (always, by path) or the copy callout, so not repeated as a tag. */
const SAID_ELSEWHERE: ReadonlySet<StatusTag['key']> = new Set(['always', 'path', 'copy']);

/**
 * The selected item's evidence. A hook reads as its cause chain (when, called by, the file it calls)
 * above the config with the calling line marked. Any other file reads as who reads it and when, how
 * large it is, and what differs from the other tool's copy, above its content; a Markdown file reads as
 * a document, those facts after it.
 */
export function SetupItemDetail({
  item,
  report,
  problem,
  current,
  largestIn = null,
  headingId,
  showVendorMarks = true,
  onAskAgent = null,
  experiments = null,
  renderDocument = null,
  scrollScope = null,
  t,
}: {
  item: SetupItem;
  report: HarnessReport;
  problem: SetupProblem | null;
  current: boolean;
  /** Reads a Markdown file as a document; without it, its lines are shown. */
  renderDocument?: RenderDocument | null;
  scrollScope?: string | null;
  /** Context's links to the records that tested this file; null elsewhere, which draws none. */
  experiments?: ExperimentLinks | null;
  /** The group's name when this file is the largest in it. */
  largestIn?: string | null;
  headingId?: string;
  showVendorMarks?: boolean;
  /** Fills the agent conversation's input box with a fix request; null where no agent is ready. */
  onAskAgent?: ((prompt: string) => void) | null;
  t: TranslateFn;
}) {
  const chain = causeChain(item);
  const missing = item.hookStatus === 'missing';
  const consequence = consequenceOf(item, problem, t);
  const configText = chain && item.namedBy ? report.contents.get(item.namedBy) : undefined;
  const { namedBy, label, events, hookStatus } = item;
  const preview = useMemo(
    () => (chain && namedBy && configText !== undefined ? configPreview(namedBy, configText, { label, events, hookStatus }) : null),
    [chain, namedBy, configText, label, events, hookStatus],
  );
  if (!chain) {
    return (
      <FileDetail
        item={item}
        report={report}
        problem={problem}
        consequence={consequence}
        current={current}
        largestIn={largestIn}
        headingId={headingId}
        showVendorMarks={showVendorMarks}
        onAskAgent={onAskAgent}
        experiments={experiments}
        renderDocument={renderDocument}
        scrollScope={scrollScope}
        t={t}
      />
    );
  }
  /* A hook's config shows above; below it, the script itself when the disk has it. */
  const shown = item.hasContent ? item.path : null;
  return (
    <InspectorLayout
      data-testid={current ? 'harness-item-detail' : undefined}
      data-harness-item={item.key}
      head={
        <div data-detail-head className="flex flex-wrap items-center gap-2">
          <h2 id={headingId} className={cn('min-w-0 font-mono text-body-lg text-[color:var(--color-text-primary)]', BREAKABLE)}>
            <Breakable text={item.label} />
          </h2>
          <ItemStatus item={item} warnings={!consequence} t={t} />
        </div>
      }
      foot={
        <DetailActions
          path={copyTarget(item.namedBy ?? item.path)}
          label={t('loop.copyConfigPath')}
          tools={item.tools}
          fix={fixRequestOf(item, problem, preview)}
          onAskAgent={onAskAgent}
          t={t}
        />
      }
    >
      {consequence ? (
        <p data-harness-consequence className="text-pretty text-body text-[color:var(--color-amber-source-text-a95)]">
          {consequence}
        </p>
      ) : null}
      <HarnessCauseChain chain={chain} t={t} />
      {chain.links[1] === 'unchecked' ? (
        <p data-harness-chain-unchecked className="-mt-2 text-pretty text-label text-[color:var(--color-text-tertiary)]">
          {t('loop.chainUnchecked')}
        </p>
      ) : null}
      {missing ? null : <StatusHints item={item} t={t} />}
      {preview && item.namedBy ? <HarnessConfigPreview path={item.namedBy} preview={preview} missing={missing} t={t} /> : null}
      {shown ? (
        <HarnessDriftDiff paths={[shown]} texts={[report.contents.get(shown) ?? '']} current={current} showVendorMarks={showVendorMarks} t={t} />
      ) : null}
    </InspectorLayout>
  );
}

/** A file's text, or for a file Atlas reads only part of, that part on lines under a line saying so. */
export function ShownFile({
  path,
  text,
  current,
  showVendorMarks,
  fill = false,
  whole = false,
  named = false,
  t,
}: {
  path: string;
  text: string;
  current: boolean;
  showVendorMarks: boolean;
  /** Fills the inspector's remaining height with the file's lines. */
  fill?: boolean;
  /** Every line, on a sheet that scrolls. */
  whole?: boolean;
  /** The head's title is this path. */
  named?: boolean;
  t: TranslateFn;
}) {
  const part = projectedPart(path);
  const diff = (
    <HarnessDriftDiff
      paths={[path]}
      texts={[part ? readableProjection(part, text) : text]}
      current={current}
      showVendorMarks={showVendorMarks}
      fill={fill}
      whole={whole}
      named={named}
      t={t}
    />
  );
  if (!part) return diff;
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', fill && 'min-h-0 flex-1')}>
      <p data-harness-projected={part} className="text-pretty text-label text-[color:var(--color-text-tertiary)]">
        {t(`projected.${part}`)}
      </p>
      {diff}
    </div>
  );
}

function FileDetail({
  item,
  report,
  problem,
  consequence,
  current,
  largestIn,
  headingId,
  showVendorMarks,
  onAskAgent,
  experiments,
  renderDocument,
  scrollScope,
  t,
}: {
  item: SetupItem;
  report: HarnessReport;
  problem: SetupProblem | null;
  consequence: string | null;
  current: boolean;
  largestIn: string | null;
  headingId?: string;
  showVendorMarks: boolean;
  onAskAgent: ((prompt: string) => void) | null;
  experiments: ExperimentLinks | null;
  renderDocument: RenderDocument | null;
  scrollScope: string | null;
  t: TranslateFn;
}) {
  const capped = item.ruleId === 'agents-md' || item.ruleId === 'nested-agents-md';
  const when = readWhen(item);
  const skill = when === 'skill';
  const title = fileTitle(item, skill);
  const omit = when ? SAID_ELSEWHERE : new Set<StatusTag['key']>(['copy']);
  const twin = item.pairPaths && item.differsFrom ? item.pairPaths : null;
  const twinKind = item.ruleId === 'claude-agents' || item.ruleId === 'agents-agents' ? 'subagent' : 'skill';
  const shown = item.hasContent ? item.path : item.namedBy && report.contents.has(item.namedBy) ? item.namedBy : null;
  /* An open preview names its file above its lines, so the head names the path only when none does. */
  const previewNamesPath = shown === item.path && !twin && !skill;
  /* No record names the file: no row, not a zero. */
  const tested = experiments ? experiments.subjectsOf(item) : [];
  const facts = (
    <>
      {when ? (
        <p data-harness-read-when={when} className="text-pretty text-body text-[color:var(--color-text-primary)]">
          {t(`readWhen.${when}`, { tools: item.tools.map((tool) => AGENT_TOOL_LABELS[tool]).join(', ') })}
        </p>
      ) : null}
      {skill ? <SkillRead item={item} largestIn={largestIn} t={t} /> : null}
      <dl className="-my-2.5 shrink-0 divide-y divide-[color:var(--color-overlay-1)] empty:hidden">
        {item.bytes !== null && !skill ? (
          <Fact label={t('detailSize')}>
            <p className="text-body tabular-nums text-[color:var(--color-text-primary)]">
              <span className="font-[var(--font-weight-emphasis)]">{formatBytes(item.bytes)}</span>
              {largestIn ? <span className="text-[color:var(--color-text-secondary)]">{` · ${t('sizeLargest', { group: largestIn })}`}</span> : null}
            </p>
            {capped ? <CodexShare report={report} t={t} /> : null}
          </Fact>
        ) : null}
        {item.tools.length > 0 ? (
          <Fact label={t('detailReadBy')}>
            <ReadBy tools={item.tools} ruleId={item.ruleId} t={t} />
          </Fact>
        ) : null}
        {item.declaration ? (
          <Fact label={t('detailDeclared')}>
            <p className={cn('font-mono text-label text-[color:var(--color-text-secondary)]', BREAKABLE)}>
              <Breakable text={item.declaration} />
            </p>
          </Fact>
        ) : null}
        {experiments && tested.length > 0 ? (
          <Fact label={t('detailExperiments')}>
            <TestedBy tested={tested} open={experiments.open} t={t} />
          </Fact>
        ) : null}
      </dl>
    </>
  );
  if (renderDocument && shown === item.path && shown.endsWith('.md') && !twin) {
    return (
      <FileSheet
        path={item.path}
        itemKey={item.key}
        headingId={headingId}
        scrollKey={scrollScope && `${scrollScope}:harness-file:${item.key}`}
        action={<AskForFix fix={fixRequestOf(item, problem, null)} onAskAgent={onAskAgent} t={t} />}
        consequence={consequence}
        text={renderDocument({ path: shown, text: report.contents.get(shown) ?? '' })}
        facts={
          <div className="flex flex-col gap-4">
            <ItemStatus item={item} warnings={!consequence} omit={omit} t={t} />
            {facts}
          </div>
        }
        t={t}
      />
    );
  }
  return (
    <InspectorLayout
      data-testid={current ? 'harness-item-detail' : undefined}
      data-harness-item={item.key}
      head={
        <div data-detail-head className="flex flex-col gap-1">
          <h2 id={headingId} className={cn('font-mono text-body-lg text-[color:var(--color-text-primary)]', BREAKABLE)}>
            <Breakable text={title} />
          </h2>
          {title !== item.path && !previewNamesPath ? (
            <p data-harness-detail-path className={cn('font-mono text-label text-[color:var(--color-text-tertiary)]', BREAKABLE)}>
              <Breakable text={item.path} />
            </p>
          ) : null}
          <ItemStatus item={item} warnings={!consequence} omit={omit} t={t} />
        </div>
      }
      foot={
        <DetailActions
          path={copyTarget(item.path)}
          label={t('loop.copyPath')}
          tools={[]}
          fix={fixRequestOf(item, problem, null)}
          onAskAgent={onAskAgent}
          t={t}
        />
      }
    >
      {consequence ? (
        <p data-harness-consequence className="text-pretty text-body text-[color:var(--color-amber-source-text-a95)]">
          {consequence}
        </p>
      ) : null}
      {facts}
      {twin ? (
        <HarnessDriftSummary
          paths={twin}
          texts={[report.contents.get(twin[0]) ?? '', report.contents.get(twin[1]) ?? '']}
          self={item.differsFrom === 'claude-code' ? 1 : 0}
          kind={twinKind}
          showVendorMarks={showVendorMarks}
          t={t}
        />
      ) : shown ? (
        <ShownFile path={shown} text={report.contents.get(shown) ?? ''} current={current} showVendorMarks={showVendorMarks} fill named={title === shown} t={t} />
      ) : null}
    </InspectorLayout>
  );
}
