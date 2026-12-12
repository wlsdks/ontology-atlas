import { useMemo, type ReactNode } from 'react';
import type { useTranslations } from 'use-intl';

import { AGENT_TOOL_LABELS, guideCitation, type AgentTool, type HarnessReport } from '@/entities/agent-files';

import { HarnessDriftDiff } from './HarnessDriftDiff';
import { badgeClass } from '@/shared/ui/badge-class';
import { controlClass } from '@/shared/ui/control-class';
import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { Button } from '@/shared/ui';

import { causeChain } from '../lib/cause-chain';
import { fixRequestOf, type FixRequest } from '../lib/fix-request';
import { configPreview } from '../lib/config-preview';
import type { SetupItem, SetupProblem } from '../model/harness-setup';
import { HarnessCauseChain } from './HarnessCauseChain';
import { HarnessConfigPreview } from './HarnessConfigPreview';
import { formatBytes } from './harness-setup-format';

export const WARNING_BADGE =
  'border border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-amber-source-a12)] text-[color:var(--color-amber-source-a90)]';

/**
 * A detail's title row. Inside a right column taller than the window (`data-overflows` on the
 * `group/detail` column), it sticks to the top of the page scroller, so the column's bottom and
 * the title that names it stay in view together; the negative margins keep its box where it was.
 */
export const DETAIL_HEAD =
  '-mx-4.5 -my-2 px-4.5 py-2 min-[1040px]:group-data-[overflows]/detail:sticky min-[1040px]:group-data-[overflows]/detail:top-0 min-[1040px]:group-data-[overflows]/detail:z-[1] min-[1040px]:group-data-[overflows]/detail:bg-[color:var(--color-panel)]';

export const NEUTRAL_BADGE = 'border border-[color:var(--color-border-soft)] text-[color:var(--color-text-tertiary)]';

const FACT_LABEL = 'text-label text-[color:var(--color-text-quaternary)]';

export type TranslateFn = ReturnType<typeof useTranslations<'harness'>>;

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
                ↗{t('toolsSource')}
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
  key: 'missing' | 'wired' | 'approval' | 'always' | 'path' | 'allow' | 'ask' | 'deny' | 'copy' | 'imported' | 'unwired';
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
  if (item.hookStatus === 'wired') tags.push({ key: 'wired', warning: false });
  if (item.approvalGate) tags.push({ key: 'approval', warning: false });
  if (item.loading) tags.push({ key: item.loading, warning: false });
  for (const list of PERMISSION_LISTS) {
    if (item.permissionCounts?.[list]) tags.push({ key: list, warning: false });
  }
  if (item.differsFrom) tags.push({ key: 'copy', warning: false });
  if (item.importedByClaudeMd) tags.push({ key: 'imported', warning: false });
  if (item.unwired) tags.push({ key: 'unwired', warning: false });
  return tags;
}

export function tagText(tag: StatusTag, item: SetupItem, t: TranslateFn): { text: string; hint?: string } {
  switch (tag.key) {
    case 'missing':
      return { text: t('hookMissing'), hint: t('hookMissingHint') };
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
    case 'imported':
      return { text: t('importedByClaudeMd') };
    case 'unwired':
      return { text: t('hookUnwired') };
  }
}

export function ItemStatus({
  item,
  oneLine = false,
  warnings = true,
  t,
}: {
  item: SetupItem;
  oneLine?: boolean;
  /** Off where a sentence beside the tags already states the warning. */
  warnings?: boolean;
  t: TranslateFn;
}) {
  const tags = statusTags(item).filter((tag) => warnings || !tag.warning);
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

function fixRequestText(request: FixRequest, t: TranslateFn): string {
  return request.kind === 'hook-missing'
    ? t('loop.askAgentHookMissing', { script: request.script, config: request.config, event: request.event, line: request.line })
    : t('loop.askAgentCodexCap', { path: request.path, size: formatBytes(request.bytes) });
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
      {asks ? (
        <Button variant="outline" size="sm" data-testid="harness-ask-agent" onClick={() => onAskAgent(fixRequestText(fix, t))}>
          {t('loop.askAgent')}
        </Button>
      ) : null}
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

function consequenceOf(problem: SetupProblem | null, t: TranslateFn): string | null {
  if (!problem) return null;
  return problem.kind === 'hook-missing'
    ? t('loop.consequenceMissing')
    : t('problemCodexCap', { size: formatBytes(problem.bytes) });
}

/**
 * The selected item's evidence. A hook reads as its cause chain (when, called by, the file it calls)
 * above the config with the calling line marked; any other item as its facts above its content.
 */
export function SetupItemDetail({
  item,
  report,
  problem,
  current,
  headingId,
  showVendorMarks = true,
  onAskAgent = null,
  t,
}: {
  item: SetupItem;
  report: HarnessReport;
  problem: SetupProblem | null;
  current: boolean;
  headingId?: string;
  showVendorMarks?: boolean;
  /** Fills the agent conversation's input box with a fix request; null where no agent is ready. */
  onAskAgent?: ((prompt: string) => void) | null;
  t: TranslateFn;
}) {
  const capped = item.ruleId === 'agents-md' || item.ruleId === 'nested-agents-md';
  const chain = causeChain(item);
  const missing = item.hookStatus === 'missing';
  const consequence = consequenceOf(problem, t);
  const configText = chain && item.namedBy ? report.contents.get(item.namedBy) : undefined;
  const { namedBy, label, events, hookStatus } = item;
  const preview = useMemo(
    () => (chain && namedBy && configText !== undefined ? configPreview(namedBy, configText, { label, events, hookStatus }) : null),
    [chain, namedBy, configText, label, events, hookStatus],
  );
  /* A hook's config shows above; below it, the script itself when the disk has it. */
  const shown = item.hasContent ? item.path : !chain && item.namedBy && report.contents.has(item.namedBy) ? item.namedBy : null;
  const sides = item.pairPaths ?? (shown ? [shown] : null);
  return (
    <div
      data-testid={current ? 'harness-item-detail' : undefined}
      data-harness-item={item.key}
      className="flex flex-col gap-4"
    >
      <div data-detail-head className={cn(DETAIL_HEAD, 'flex flex-wrap items-center gap-2')}>
        <h2 id={headingId} className="min-w-0 break-all font-mono text-body-lg text-[color:var(--color-text-primary)]">
          {item.label}
        </h2>
        <ItemStatus item={item} warnings={!consequence} t={t} />
      </div>
      {consequence ? (
        <p data-harness-consequence className="-mt-1 text-pretty text-body text-[color:var(--color-amber-source-text-a95)]">
          {consequence}
        </p>
      ) : null}
      {chain ? (
        <>
          <HarnessCauseChain chain={chain} t={t} />
          {chain.links[1] === 'unchecked' ? (
            <p data-harness-chain-unchecked className="-mt-2 text-pretty text-label text-[color:var(--color-text-tertiary)]">
              {t('loop.chainUnchecked')}
            </p>
          ) : null}
          {missing ? null : <StatusHints item={item} t={t} />}
        </>
      ) : (
        <dl className="divide-y divide-[color:var(--color-overlay-1)]">
          {item.label !== item.path ? (
            <Fact label={t('detailPath')}>
              <p className="break-all font-mono text-label text-[color:var(--color-text-secondary)]">{item.path}</p>
            </Fact>
          ) : null}
          {item.tools.length > 0 ? (
            <Fact label={t('detailReadBy')}>
              <ReadBy tools={item.tools} ruleId={item.ruleId} t={t} />
            </Fact>
          ) : null}
          {item.bytes !== null ? (
            <Fact label={t('detailSize')}>
              <p className="text-body tabular-nums text-[color:var(--color-text-primary)]">{formatBytes(item.bytes)}</p>
              {capped ? <CodexShare report={report} t={t} /> : null}
            </Fact>
          ) : null}
          {statusTags(item).length > 0 ? (
            <Fact label={t('detailStatus')}>
              <ItemStatus item={item} t={t} />
              <StatusHints item={item} t={t} />
            </Fact>
          ) : null}
          {item.declaration ? (
            <Fact label={t('detailDeclared')}>
              <p className="break-all font-mono text-label text-[color:var(--color-text-secondary)]">{item.declaration}</p>
            </Fact>
          ) : null}
        </dl>
      )}
      <DetailActions
        path={copyTarget(chain && item.namedBy ? item.namedBy : item.path)}
        label={t(chain ? 'loop.copyConfigPath' : 'loop.copyPath')}
        tools={chain ? item.tools : []}
        fix={fixRequestOf(item, problem, preview)}
        onAskAgent={onAskAgent}
        t={t}
      />
      {preview && item.namedBy ? <HarnessConfigPreview path={item.namedBy} preview={preview} missing={missing} t={t} /> : null}
      {sides ? (
        <HarnessDriftDiff
          paths={sides}
          texts={sides.map((path) => report.contents.get(path) ?? '')}
          current={current}
          showVendorMarks={showVendorMarks}
          t={t}
        />
      ) : null}
    </div>
  );
}
