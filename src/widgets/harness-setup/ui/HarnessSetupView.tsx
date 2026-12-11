import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';
import { Info } from 'lucide-react';

import { AGENT_TOOL_LABELS, hookEventStep, type AgentTool, type HarnessReport } from '@/entities/agent-files';
import { scopeFindings, scopeHookKey } from '@/entities/agent-scopes';
import type { HarnessScopes, ScopeFile, ScopeHook } from '@/shared/lib/harness-scopes/tauri-harness-scopes';
import { cn } from '@/shared/lib/cn';
import { Chip, EmptyState } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { ProblemKinds } from '../lib/file-marks';
import { loopTier, WORK_COLUMNS, type LoopTier } from '../lib/loop-layout';
import {
  buildHarnessSetup,
  itemHolds,
  SECTION_GROUPS,
  type HarnessSetup,
  type SetupGroup,
  type SetupGroupId,
  type SetupProblem,
  type SetupSectionId,
  type ToolFilter,
} from '../model/harness-setup';
import {
  displayPath,
  isHookGroup,
  reportItemFor,
  scopeHookGroups,
  scopeOptionKey,
  type ScopeHookGroup,
} from '../model/scope-hook-groups';
import { HarnessImproveLine } from './HarnessImproveLine';
import { HarnessItemList, categorySize, moveInPane, optionsOf, type SetupArea, type SetupCategory } from './HarnessItemList';
import { HarnessLoopStrip } from './HarnessLoopStrip';
import { HarnessSessionLoad } from './HarnessSessionLoad';
import { HarnessStageItems } from './HarnessStageItems';
import { HarnessSwap } from './HarnessSwap';
import { HarnessToolFilter } from './HarnessToolFilter';
import { ScopeHookDetail, ScopeHookList, type ExplainScope } from './scope-hooks';
import { SetupItemDetail } from './harness-setup-item';

const DETAIL_TITLE_ID = 'harness-item-detail-title';

const ITEMS_TITLE_ID = 'harness-items-title';

const PANEL = 'rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]';

/** Every category of every stage stays drawn, empty ones dashed, so the strip keeps one shape. */
const EVERY_STAGE_GROUP: ReadonlySet<SetupGroupId> = new Set(Object.values(SECTION_GROUPS).flat());

/** Before the slot is measured (and in a prerendered page) the view composes for a desktop window. */
const UNMEASURED_TIER: LoopTier = 'regular';

function useLoopTier(slot: HTMLElement | null): LoopTier {
  const [tier, setTier] = useState<LoopTier>(UNMEASURED_TIER);
  useLayoutEffect(() => {
    if (!slot) return;
    const measure = () => {
      const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setTier(loopTier(slot.clientWidth, remPx));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    return () => observer.disconnect();
  }, [slot]);
  return tier;
}

function categoryKey(section: string, group: SetupGroup['id']): string {
  return `${section}:${group}`;
}

/**
 * Every category the repository has, in reading order, with what the tool filter leaves in it: a
 * category the filter empties stays listed with 0; one that holds nothing under any filter is
 * `absent`. O(categories + items + problems).
 */
function areasOf(
  all: HarnessSetup,
  shown: HarnessSetup,
  scopeGroups: ReadonlyMap<SetupGroupId, ScopeHookGroup> | null,
  scopeGroupsAll: ReadonlyMap<SetupGroupId, ScopeHookGroup> | null,
): SetupArea[] {
  const categoryOfItem = new Map<string, string>();
  for (const section of shown.sections) {
    for (const group of [...section.groups, ...section.aside]) {
      for (const item of group.items) {
        for (const key of [item.key, ...(item.files ?? []).map((file) => file.key)]) {
          categoryOfItem.set(key, categoryKey(section.id, group.id));
        }
      }
    }
  }
  const problemsByCategory = new Map<string, number>();
  const firstProblemBySection = new Map<string, SetupProblem>();
  for (const problem of shown.problems) {
    const key = categoryOfItem.get(problem.itemKey);
    if (!key) continue;
    problemsByCategory.set(key, (problemsByCategory.get(key) ?? 0) + 1);
    const section = key.slice(0, key.indexOf(':'));
    if (!firstProblemBySection.has(section)) firstProblemBySection.set(section, problem);
  }
  return all.sections.map((section) => {
    const shownSection = shown.sections.find((candidate) => candidate.id === section.id);
    const category = (group: SetupGroup): SetupCategory => {
      const key = categoryKey(section.id, group.id);
      const visible = [...(shownSection?.groups ?? []), ...(shownSection?.aside ?? [])].find((candidate) => candidate.id === group.id);
      const count = scopeGroups && isHookGroup(group.id) ? (scopeGroups.get(group.id)?.count ?? 0) : undefined;
      const countAll = scopeGroupsAll && isHookGroup(group.id) ? (scopeGroupsAll.get(group.id)?.count ?? 0) : group.items.length;
      return {
        key,
        id: group.id,
        items: visible?.items ?? [],
        bytes: visible?.bytes ?? 0,
        problems: problemsByCategory.get(key) ?? 0,
        count,
        absent: countAll === 0,
      };
    };
    const categories = section.groups.map(category);
    const aside = section.aside.map(category);
    return {
      id: section.id,
      total: scopeGroups ? categories.reduce((sum, entry) => sum + categorySize(entry), 0) : (shownSection?.total ?? 0),
      problems: [...categories, ...aside].reduce((sum, entry) => sum + entry.problems, 0),
      firstProblem: firstProblemBySection.get(section.id) ?? null,
      categories,
      aside,
    };
  });
}

interface ScopeOption {
  key: string;
  file: ScopeFile;
  hook: ScopeHook;
}

function scopeOptionsOf(group: ScopeHookGroup | null | undefined): ScopeOption[] {
  return (group?.headings ?? []).flatMap(({ file, hooks }) => hooks.map((hook) => ({ key: scopeOptionKey(file, hook), file, hook })));
}

/**
 * Harness › Setup as the loop an agent walks: the three stages above, the selected category's items
 * and the selected item's evidence below; when wide, every item under its own stage and the
 * evidence in a column of its own. Nothing opens over the page.
 *
 * `initialCategory` names the category to open first (`<section>:<group>`). `reveal={false}` keeps
 * the view from scrolling its host page or moving focus, and `showVendorMarks={false}` leaves the
 * agent tools' logos out (their names stay), for a copy of the screen that plays inside another page.
 */
export function HarnessSetupView({
  report,
  sourceRoot,
  initialCategory,
  reveal: revealOnSelect = true,
  showVendorMarks = true,
  scopes = null,
  scopesReading = false,
  onExplainScope,
  onAskAgent = null,
}: {
  report: HarnessReport;
  sourceRoot: string;
  initialCategory?: string;
  reveal?: boolean;
  showVendorMarks?: boolean;
  /** Every scope's settings files, once the app has read them; `null` lists the repository's alone. */
  scopes?: HarnessScopes | null;
  /** The first read of the other settings files is still running. */
  scopesReading?: boolean;
  onExplainScope?: ExplainScope;
  /** Drafts a fix request in the agent conversation, never sending it; null where no agent is ready. */
  onAskAgent?: ((prompt: string) => void) | null;
}) {
  const t = useTranslations('harness');
  const [filter, setFilter] = useState<ToolFilter>(null);
  const scopeGroupsAll = useMemo(() => (scopes ? scopeHookGroups(scopes, null) : null), [scopes]);
  const scopeGroups = useMemo(
    () => (scopes ? (filter === null ? scopeGroupsAll : scopeHookGroups(scopes, filter)) : null),
    [scopes, scopeGroupsAll, filter],
  );
  const keep = useMemo(() => new Set<SetupGroupId>([...EVERY_STAGE_GROUP, ...(scopeGroupsAll?.keys() ?? [])]), [scopeGroupsAll]);
  const findings = useMemo(
    () => (scopes ? scopeFindings(scopes, (event) => hookEventStep(event) === 'guardrails') : null),
    [scopes],
  );
  const all = useMemo(() => buildHarnessSetup(report, null, keep), [report, keep]);
  const setup = useMemo(() => (filter === null ? all : buildHarnessSetup(report, filter, keep)), [all, report, filter, keep]);
  const areas = useMemo(() => areasOf(all, setup, scopeGroups, scopeGroupsAll), [all, setup, scopeGroups, scopeGroupsAll]);
  const categories = useMemo(() => areas.flatMap((area) => [...area.categories, ...area.aside]), [areas]);

  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const tier = useLoopTier(slot);
  const wide = tier === 'wide';

  const problemKinds = useMemo<ProblemKinds>(
    () => new Map(setup.problems.map((problem) => [problem.itemKey, problem.kind])),
    [setup.problems],
  );
  const problemOf = (itemKey: string) => setup.problems.find((problem) => problem.itemKey === itemKey) ?? null;
  const scopeOptionsByKey = useMemo(
    () => new Map([...(scopeGroups?.values() ?? [])].flatMap((group) => scopeOptionsOf(group)).map((option) => [option.key, option])),
    [scopeGroups],
  );

  const [chosenCategory, setChosenCategory] = useState<string | null>(initialCategory ?? null);
  const [chosenItem, setChosenItem] = useState<string | null>(null);

  const category =
    categories.find((entry) => entry.key === chosenCategory && categorySize(entry) > 0) ??
    categories.find((entry) => entry.problems > 0) ??
    categories.find((entry) => categorySize(entry) > 0);
  const scopeGroupOf = (entry: SetupCategory | undefined) =>
    entry && scopes && isHookGroup(entry.id) ? (scopeGroups?.get(entry.id) ?? null) : null;
  const scopeGroup = scopeGroupOf(category);
  const scopeOptions = scopeOptionsOf(scopeGroup);
  const reportItemOf = (file: ScopeFile, hook: ScopeHook) => (scopes ? reportItemFor(file, hook, scopes, all.items) : null);
  const selectedScope = scopeGroup
    ? (scopeOptions.find((option) => option.key === chosenItem) ??
      scopeOptions.find((option) => {
        const item = reportItemOf(option.file, option.hook);
        return item !== null && problemKinds.has(item.key);
      }) ??
      scopeOptions[0] ??
      null)
    : null;
  const options = scopeGroup ? [] : optionsOf(category?.items ?? []);
  const selectedOption =
    options.find((option) => option.item.key === chosenItem) ??
    options.find((option) => problemKinds.has(option.item.key)) ??
    options[0] ??
    null;
  const selected = selectedOption?.item ?? null;
  const outside = findings?.lines.find((finding) => finding.kind === 'outside') ?? null;
  const outsideFiles = scopes
    ? scopes.files.filter(
        (file) =>
          (file.picked || file.scope === 'user' || file.scope === 'managed' || file.scope === 'system') &&
          file.hooks.length > 0 &&
          (filter === null || file.tool === filter),
      )
    : [];

  /** Whichever container holds the item rows: the list pane, or the stages' items when wide. */
  const rowsRef = useRef<HTMLDivElement | null>(null);
  const detailRef = useRef<HTMLDivElement | null>(null);
  const selectedKey = selectedScope?.key ?? selected?.key ?? null;
  useLayoutEffect(() => {
    if (detailRef.current) detailRef.current.scrollTop = 0;
    if (!revealOnSelect || !selectedKey || !window.matchMedia('(min-width: 64rem)').matches) return;
    rowsRef.current?.querySelector<HTMLElement>(`[data-option-key="${CSS.escape(selectedKey)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedKey, revealOnSelect]);

  const selectCategory = (key: string) => {
    setChosenCategory(key);
    setChosenItem(null);
  };
  const reveal = (key: string) => {
    if (!revealOnSelect || tier === 'stack') return;
    requestAnimationFrame(() => {
      rowsRef.current?.querySelector<HTMLElement>(`[data-option-key="${CSS.escape(key)}"]:not([inert] *)`)?.focus();
    });
  };
  const categoryOfOption = (key: string): string | null => {
    const scopeOption = scopeOptionsByKey.get(key);
    if (scopeOption) {
      return categories.find((entry) => scopeOptionsOf(scopeGroupOf(entry)).some((option) => option.key === key))?.key ?? null;
    }
    return categories.find((entry) => entry.items.some((item) => itemHolds(item, key)))?.key ?? null;
  };
  const selectItem = (key: string) => {
    const holder = categoryOfOption(key);
    if (holder) setChosenCategory(holder);
    setChosenItem(key);
  };
  /* With every scope read, a hook category lists hooks by file, so a scanned hook's key is found through its file. */
  const scopeKeyOfItem = (itemKey: string): string | null => {
    if (!scopes) return null;
    for (const option of scopeOptionsByKey.values()) {
      if (reportItemFor(option.file, option.hook, scopes, all.items)?.key === itemKey) return option.key;
    }
    return null;
  };
  const showProblem = (stage: SetupSectionId) => {
    const problem = areas.find((area) => area.id === stage)?.firstProblem;
    if (!problem) return;
    const key = scopeKeyOfItem(problem.itemKey) ?? problem.itemKey;
    selectItem(key);
    reveal(key);
  };
  const showFirstOutside = () => {
    if (outside?.kind !== 'outside' || !scopes || !scopeGroups) return;
    for (const option of scopeOptionsByKey.values()) {
      if (option.file.id !== outside.first.fileId || scopeHookKey(option.file.id, option.hook) !== outside.first.hookKey) continue;
      selectItem(option.key);
      reveal(option.key);
      return;
    }
  };

  const tools = useMemo(() => {
    const found = new Set<AgentTool>([...all.tools, ...(scopes?.files ?? []).filter((file) => file.hooks.length > 0).map((file) => file.tool)]);
    return (Object.keys(AGENT_TOOL_LABELS) as AgentTool[]).filter((tool) => found.has(tool));
  }, [all.tools, scopes]);

  if (categories.every((entry) => categorySize(entry) === 0) && all.items.size === 0) {
    return <EmptyState title={t('empty')} description={t('emptyBody')} />;
  }

  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const lead = (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-3 text-pretty text-body text-[color:var(--color-text-secondary)]">
        {t('loop.lede')}
        <span data-testid="harness-read-from" title={t('sourceRoot', { path: sourceRoot })} className="min-w-0 truncate font-mono text-label text-[color:var(--color-text-quaternary)]">
          <span className="sr-only">{t('sourceRoot', { path: '' })}</span>
          {sourceRoot}
        </span>
      </p>
      {tools.length > 1 ? <HarnessToolFilter tools={tools} value={filter} tier={tier} onChange={setFilter} t={t} /> : null}
    </div>
  );

  const outsideRow =
    outside?.kind === 'outside' && scopes ? (
      <div data-testid="harness-scopes-outside" className="flex min-w-0 shrink-0 items-center gap-2.5">
        <Info size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
        <p className="min-w-0 truncate text-body text-[color:var(--color-text-secondary)]">
          <span className="text-[color:var(--color-text-primary)]">{say('scopes.finding.outside', { count: outside.count })}</span>
          {outsideFiles.map((file) => (
            <span key={file.id} className="text-[color:var(--color-text-tertiary)]">
              {' · '}
              <code className="font-mono text-label text-[color:var(--color-text-secondary)]">{displayPath(file.path, scopes)}</code> {file.hooks.length}
            </span>
          ))}
          <span data-testid="harness-scopes-read-note" className="text-label text-[color:var(--color-text-tertiary)]">
            {' · '}
            {t('scopes.readNote')}
          </span>
        </p>
        <Chip size="sm" hoverSurface="lift" data-testid="harness-scopes-outside-show" onClick={showFirstOutside} className="shrink-0">
          {say('scopes.finding.outsideShow')}
        </Chip>
      </div>
    ) : null;

  const onStripKeys = (event: KeyboardEvent<HTMLElement>) => moveInPane(event, selectCategory);
  const strip = (
    <HarnessLoopStrip
      areas={areas}
      tier={tier}
      selectedKey={category?.key ?? null}
      problemKinds={problemKinds}
      contextLead={<HarnessSessionLoad claudeBytes={all.claudeSessionBytes} codex={all.codexSession} filter={filter} t={t} />}
      onSelect={selectCategory}
      onShowProblem={showProblem}
      onKeyDown={onStripKeys}
      t={t}
    />
  );

  const scopeList = (entry: SetupCategory, labelledBy: string, selectedOptionKey: string | null) => {
    const group = scopeGroupOf(entry);
    if (!group || !scopes || !findings) return null;
    return (
      <ScopeHookList
        group={group}
        categoryId={entry.id}
        scopes={scopes}
        findings={findings}
        reportItems={all.items}
        selectedKey={selectedOptionKey}
        labelledBy={labelledBy}
        onSelect={selectItem}
        onExplain={onExplainScope}
        t={t}
      />
    );
  };

  const itemsList = (key: string, current: boolean) => {
    const entry = categories.find((candidate) => candidate.key === key);
    if (!entry) return null;
    const headingId = current ? ITEMS_TITLE_ID : undefined;
    return (
      <>
        <h2 id={headingId} className="flex items-baseline gap-2 border-b border-[color:var(--color-divider)] px-3.5 pb-2.5 pt-3">
          <span className="shrink-0 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {t(`groups.${entry.id}`)}
          </span>
          <span className="min-w-0 truncate text-label text-[color:var(--color-text-tertiary)]">
            <span className="tabular-nums">{categorySize(entry)}</span> · {t(`loop.groupLine.${entry.id}`)}
          </span>
        </h2>
        <div className="p-1.5">
          {scopeList(entry, ITEMS_TITLE_ID, current ? (selectedScope?.key ?? null) : null) ?? (
            <HarnessItemList
              labelledBy={ITEMS_TITLE_ID}
              options={optionsOf(entry.items)}
              selectedKey={current ? (selected?.key ?? null) : null}
              problemKinds={problemKinds}
              showTools={filter === null}
              showMarks={showVendorMarks}
              onSelect={setChosenItem}
              t={t}
            />
          )}
          {current && scopesReading && isHookGroup(entry.id) ? (
            <p data-testid="harness-scopes-reading" className="flex items-center gap-2 px-2.5 pt-3 text-label text-[color:var(--color-text-tertiary)]">
              <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-[color:var(--color-text-quaternary)] motion-reduce:animate-none" />
              {say('scopes.reading', { file: '~/.claude/settings.json · ~/.codex/hooks.json' })}
            </p>
          ) : null}
        </div>
      </>
    );
  };

  const detailOf = (key: string, current: boolean) => {
    const scopeOption = scopes && findings ? scopeOptionsByKey.get(key) : undefined;
    if (scopeOption && scopes && findings) {
      return (
        <div className="@container/guide-detail">
          <ScopeHookDetail
            file={scopeOption.file}
            hook={scopeOption.hook}
            scopes={scopes}
            findings={findings}
            reportItem={reportItemOf(scopeOption.file, scopeOption.hook)}
            headingId={current ? DETAIL_TITLE_ID : `${DETAIL_TITLE_ID}-leaving`}
            onExplain={onExplainScope}
            t={t}
          />
        </div>
      );
    }
    const item = setup.items.get(key) ?? all.items.get(key);
    if (!item) return null;
    return (
      <div className="flex min-h-0 flex-1 flex-col @container/guide-detail">
        <SetupItemDetail
          item={item}
          report={report}
          problem={problemOf(item.key)}
          current={current}
          headingId={current ? DETAIL_TITLE_ID : undefined}
          showVendorMarks={showVendorMarks}
          wrap={wide}
          fillHeight={tier === 'compact' || tier === 'regular'}
          onAskAgent={current ? onAskAgent : null}
          t={t}
        />
      </div>
    );
  };

  const detailPane = (
    <aside
      ref={detailRef}
      aria-labelledby={DETAIL_TITLE_ID}
      data-testid="harness-detail-pane"
      className={cn(PANEL, 'flex min-w-0 flex-col overflow-y-auto overscroll-contain px-4.5 py-4', wide ? 'max-h-full' : tier !== 'stack' && 'min-h-0')}
    >
      <HarnessSwap token={selectedKey} render={detailOf} />
    </aside>
  );

  return (
    <section
      ref={setSlot}
      data-testid="harness-setup"
      data-harness-layout={tier}
      className={cn('flex min-h-0 flex-1 flex-col', tier === 'compact' ? 'gap-3' : 'gap-4', tier === 'stack' && 'overflow-y-auto')}
    >
      {lead}
      <HarnessImproveLine sourceRoot={sourceRoot} />
      {outsideRow}
      {wide ? (
        <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns: WORK_COLUMNS.wide }}>
          <div className="flex min-h-0 min-w-0 flex-col gap-5">
            {strip}
            <div ref={rowsRef} className="flex min-h-0 flex-1 flex-col">
              <HarnessStageItems
                areas={areas}
                selectedItemKey={selectedKey}
                problemKinds={problemKinds}
                showTools={filter === null}
                showMarks={showVendorMarks}
                onSelectItem={(_, key) => selectItem(key)}
                renderGroup={(entry, labelledBy) => scopeList(entry, labelledBy, selectedScope?.key ?? null)}
                onKeyDown={(event) => moveInPane(event, selectItem)}
                t={t}
              />
            </div>
          </div>
          <div style={{ gridColumn: 3 }} className="flex min-h-0 min-w-0 flex-col">
            {detailPane}
          </div>
        </div>
      ) : (
        <>
          {strip}
          <div
            className={cn('min-h-0 gap-3', tier === 'stack' ? 'flex flex-col' : 'grid flex-1 grid-rows-[minmax(0,1fr)]', tier === 'regular' && 'gap-4')}
            style={tier === 'stack' ? undefined : { gridTemplateColumns: WORK_COLUMNS[tier] }}
          >
            <div
              ref={rowsRef}
              data-testid="harness-items"
              onKeyDown={(event) => moveInPane(event, setChosenItem)}
              className={cn(PANEL, 'min-w-0 overflow-y-auto overscroll-contain', tier !== 'stack' && 'max-h-full self-start')}
            >
              {category ? (
                <HarnessSwap token={category.key} render={itemsList} />
              ) : (
                <p className="px-3.5 py-3 text-label text-[color:var(--color-text-quaternary)]">{t('sectionNone')}</p>
              )}
            </div>
            {detailPane}
          </div>
        </>
      )}
    </section>
  );
}
