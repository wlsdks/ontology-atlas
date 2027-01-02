import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useTranslations } from 'use-intl';

import { AGENT_TOOL_LABELS, leavesGuidesOut, type AgentTool, type HarnessReport } from '@/entities/agent-files';
import { outsideHooks } from '@/entities/agent-scopes';
import type { HarnessScopes, ScopeFile, ScopeHook, ScopeTool } from '@/shared/lib/harness-scopes/tauri-harness-scopes';
import { cn } from '@/shared/lib/cn';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { Button, buttonVariants, EmptyState, InfoHint } from '@/shared/ui';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { Link } from '@/shared/ui/routing/link';

import {
  itemHolds,
  type PermissionCounts,
  type SetupItem,
  type SetupProblem,
  type ToolFilter,
} from '../model/harness-setup';
import {
  isHookGroup,
  parityPlaces,
  parityRowCount,
  reportItemFor,
  scopeOptionKey,
  type ParityCell,
  type ParityPlace,
  type ScopeHookGroup,
} from '../model/scope-hook-groups';
import { eventMoments } from '../lib/hook-sentence';
import { checksAnswer, contextAnswer, guardrailsAnswer, type AnswerWords } from '../model/answers/section-answers';
import type { ChecksPath } from '../model/checks-path/checks-path-types';
import type { RenderDocument } from './FileSheet';
import { HarnessToolGlyphs } from './HarnessToolGlyphs';
import { categorySize, HarnessTableRows, LIST_COLUMNS, moveInPane, optionsOf, TABLE_COLUMNS, type SetupCategory } from './HarnessItemList';
import { HarnessPermissionBar } from './HarnessPermissionBar';
import { HarnessSessionLoad } from './HarnessSessionLoad';
import { formatBytes, shortLabel } from './harness-setup-format';
import { problemFix } from './fault-words';
import { AskForFix, ItemStatus, SetupItemDetail, type ExperimentLinks, type TranslateFn } from './harness-setup-item';
import { leadCell, ScopeFileNotes, ScopeHookDetail, ScopeParityList, scopeRowCells, type ExplainScope } from './scope-hooks';
import { SkipAskingDetail, SkipAskingGroup } from './HarnessSkipAsking';
import { skipOptionKey, skipRowOf, skipRowsInOrder } from '../model/skip-asking';
import { SECTION_OF_TAB, type HarnessSectionTab, type HarnessSetupModel } from './use-harness-setup-model';
import type { PathStageId } from '../model/checks-path/checks-path-types';
import { ChecksPathView } from './checks-path/ChecksPathView';
import type { EditSection } from './checks-path/edit-stage';
import type { MissedPlace } from './checks-path/MissedPress';
import { HARNESS_ROWS, HarnessInspector, HarnessListPane, HarnessPanes } from './harness-panes';

const DETAIL_TITLE_ID = 'harness-item-detail-title';

/** How many package scripts Checks lists before "Show all". */
const SCRIPTS_SHOWN = 8;

/** The tab's section fills the tab panel, so its panes run to the window's bottom edge. */
const SECTION_FILL = 'flex min-h-0 flex-1 flex-col';

const LEAD = 'text-pretty text-body text-[color:var(--color-text-secondary)]';

interface ScopeOption {
  key: string;
  cells: readonly ParityCell[];
  /** The place's tools where the row merges them; null where a list keeps one row per file. */
  tools: readonly ScopeTool[] | null;
}

function scopeOptionsOf(group: ScopeHookGroup | null, places: readonly ParityPlace[] | null): ScopeOption[] {
  if (places) return places.flatMap((place) => place.rows.map((row) => ({ key: row.key, cells: row.cells, tools: place.tools })));
  return (group?.headings ?? []).flatMap(({ file, rows }) =>
    rows.map((row) => ({ key: scopeOptionKey(file, row.hook), cells: [{ file, row }], tools: null })),
  );
}

function holdsHook(option: ScopeOption, file: ScopeFile, hook: ScopeHook): boolean {
  return option.cells.some((cell) => cell.file.id === file.id && cell.row.entries.includes(hook));
}

/** The readers every top-level row of a group shares, or null when they differ. */
function sharedReaders(items: readonly SetupItem[]): readonly AgentTool[] | null {
  const first = items[0];
  if (!first || first.tools.length === 0) return null;
  const same = items.every((item) => item.tools.length === first.tools.length && item.tools.every((tool, index) => tool === first.tools[index]));
  return same ? first.tools : null;
}

/** Context lists what every session reads first, then the largest; the other sections keep the order things run in. */
function rowsOf(tab: HarnessSectionTab, items: readonly SetupItem[]): readonly SetupItem[] {
  return tab === 'context' ? [...items].sort((a, b) => Number(b.readAtStart ?? false) - Number(a.readAtStart ?? false) || (b.bytes ?? -1) - (a.bytes ?? -1)) : items;
}

function problemText(problem: SetupProblem, t: TranslateFn): string {
  return problem.kind === 'hook-missing'
    ? `${t('hookMissing')} · ${problem.path}`
    : t('problemCodexCap', { size: formatBytes(problem.bytes) });
}

/** Each tool's permission rules summed over the settings files it reads. */
function permissionsByTool(items: readonly SetupItem[]): [AgentTool, PermissionCounts][] {
  const byTool = new Map<AgentTool, PermissionCounts>();
  for (const item of items) {
    if (!item.permissionCounts) continue;
    for (const tool of item.tools) {
      const sum = byTool.get(tool) ?? { allow: 0, ask: 0, deny: 0 };
      byTool.set(tool, {
        allow: sum.allow + item.permissionCounts.allow,
        ask: sum.ask + item.permissionCounts.ask,
        deny: sum.deny + item.permissionCounts.deny,
      });
    }
  }
  return [...byTool];
}

const EMPTY_KEYS = {
  context: { title: 'empty', body: 'emptyBody' },
  leftOut: { title: 'emptyLeftOut', body: 'emptyLeftOutBody' },
  guardrails: { title: 'guardrails.empty.title', body: 'guardrails.empty.body' },
  checks: { title: 'checks.empty.title', body: 'checks.empty.body' },
} as const;

/**
 * One step of the agent's loop as a Harness tab: its title and lead, the problems in it, a summary
 * (what each tool reads at session start, or its permission rules), and a table of its items by
 * group in the list pane, with the selected item's evidence in the docked inspector (`HarnessPanes`).
 */
export function HarnessSectionView({
  tab,
  model,
  report,
  filter,
  prelude = null,
  headAction = null,
  scopes = null,
  scopesReading = false,
  onResetFilter,
  onExplainScope,
  onAskAgent = null,
  missedPlace = null,
  showVendorMarks = true,
  initialItem = null,
  experiments = null,
  scrollScope = null,
  renderDocument,
  listSeat = null,
}: {
  tab: HarnessSectionTab;
  model: HarnessSetupModel;
  report: HarnessReport;
  filter: ToolFilter;
  /** Lines the page puts above the tab's own title (a skipped read, the first check's notice). */
  prelude?: ReactNode;
  /** What stands at the right end of the tab's title, and what it has to say under the lead. */
  headAction?: ReactNode;
  /** Every scope's settings files, once the app has read them; `null` lists the repository's alone. */
  scopes?: HarnessScopes | null;
  /** The first read of the other settings files is still running. */
  scopesReading?: boolean;
  onResetFilter: () => void;
  onExplainScope?: ExplainScope;
  /** Drafts a fix request in the agent conversation, never sending it; null where no agent is ready. */
  onAskAgent?: ((prompt: string) => void) | null;
  /** Where Checks' request for what the checks missed points; null offers none. */
  missedPlace?: MissedPlace | null;
  /** False keeps each tool's name and leaves out its logo, for a copy of the screen outside the app. */
  showVendorMarks?: boolean;
  /** The row selected on arrival, as another tab's link names it; the section's first otherwise. */
  initialItem?: string | null;
  /** Context's links from a file to the experiment records that tested it; null draws none. */
  experiments?: ExperimentLinks | null;
  /** The repository whose lists keep their place while the person is on another screen; `null` keeps none. */
  scrollScope?: string | null;
  /** Reads a Markdown file as a document. */
  renderDocument: RenderDocument;
  /** In the title bar: where the press that brings the list stands on a narrow page. */
  listSeat?: HTMLElement | null;
}) {
  const t = useTranslations('harness');
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const idPrefix = useId();
  const titleId = `${idPrefix}-title`;
  const { all, setup, areas, scopeGroups, findings, problemKinds } = model;
  const area = areas.find((entry) => entry.id === SECTION_OF_TAB[tab]);
  /* Checks draws its other groups on the path; its hook list is the Edit stage. */
  const categories: SetupCategory[] = (area ? [...area.categories, ...area.aside] : []).filter(
    (entry) => tab !== 'checks' || isHookGroup(entry.id),
  );
  /* The chosen row waits for the person's return, as the scroll does; a file opened from another tab goes before it. */
  const [keptItem, keepItem] = useArrivalMemory<string | null>(scrollScope && `${scrollScope}:harness-item:${tab}`, null);
  const [openedItem, setOpenedItem] = useState(initialItem);
  /* A narrow page shows the answer and its list, and the detail only where a row was asked for. */
  const [opensDetail] = useState(initialItem !== null || keptItem !== null);
  const setChosenItem = (key: string | null) => {
    setOpenedItem(null);
    keepItem(key);
  };
  const listPane = useRef<HTMLDivElement>(null);
  /* The hook open under Checks › Edit, which a problem's Show opens from above the stages. */
  const [openHook, setOpenHook] = useState<string | null>(null);
  const [checksStage, setChecksStage] = useArrivalMemory<PathStageId | null>(scrollScope && `${scrollScope}:harness-stage`, null);
  const [allScripts, setAllScripts] = useState(false);

  const scopeGroupOf = (entry: SetupCategory) => (scopes && isHookGroup(entry.id) ? (scopeGroups?.get(entry.id) ?? null) : null);
  /* Context and Guardrails merge a script's rows across tools; Checks keeps one row per settings file. */
  const placesByGroup = new Map(
    tab === 'checks' ? [] : categories.flatMap((entry) => {
      const group = scopeGroupOf(entry);
      return group ? [[entry.id, parityPlaces(group.headings)] as const] : [];
    }),
  );
  const placesOf = (entry: SetupCategory) => placesByGroup.get(entry.id) ?? null;
  const sizeOf = (entry: SetupCategory) => {
    const places = placesOf(entry);
    return places ? places.reduce((sum, place) => sum + place.rows.length, 0) : categorySize(entry);
  };
  const reportItemOf = (cell: ParityCell) => (scopes ? reportItemFor(cell.file, cell.row.hook, scopes, all.items) : null);
  const scopeOptionsIn = (entry: SetupCategory) => scopeOptionsOf(scopeGroupOf(entry), placesOf(entry));
  const scopeOptions = categories.flatMap(scopeOptionsIn);
  const itemOptions = categories.filter((entry) => !scopeGroupOf(entry)).flatMap((entry) => optionsOf(rowsOf(tab, entry.items)));
  /* Guardrails opens with Claude Code's settings that skip asking, read by the app only. */
  const skipShown = tab === 'guardrails' && filter !== 'codex' && (Boolean(scopes?.skipAsking) || (scopesReading && !scopes));
  const skipGroup = skipShown ? (scopes?.skipAsking ?? null) : null;
  const skipKeys = skipGroup ? skipRowsInOrder(skipGroup).map(skipOptionKey) : [];
  const holds = (key: string | null) =>
    key !== null &&
    (skipKeys.includes(key) || scopeOptions.some((option) => option.key === key) || itemOptions.some((option) => option.item.key === key));

  /* The key a problem selects: with every scope read, a hook is listed by its row's option. */
  const optionKeyOf = (itemKey: string): string => {
    if (scopes) {
      for (const option of scopeOptions) if (option.cells.some((cell) => reportItemOf(cell)?.key === itemKey)) return option.key;
    }
    return itemKey;
  };
  const sectionProblems = setup.problems.filter((problem) =>
    categories.some((entry) => entry.items.some((item) => itemHolds(item, problem.itemKey))),
  );
  /*
   * Counted over the "My computer" headings of the hook lists this tab draws, under the tool chip, so
   * the number is the rows a person counts under those headings. Context names none: its hooks are
   * rarely the question there.
   */
  const outsideHeadings = tab === 'context' ? [] : (
    categories.flatMap((entry) => scopeGroupOf(entry)?.headings ?? []).filter(({ file }) => file.scope === 'user' && !file.picked)
  );
  const outside = outsideHooks(outsideHeadings);
  /* Guardrails draws one row per script across tools, so its line counts those rows. */
  const outsideCount = tab === 'checks' ? outside.count : parityRowCount(outsideHeadings);
  const outsideFirst = outside.first;
  const outsideKey = outsideFirst
    ? (scopeOptions.find((option) => holdsHook(option, outsideFirst.file, outsideFirst.hook))?.key ?? scopeOptionKey(outsideFirst.file, outsideFirst.hook))
    : null;

  const firstGroup = categories.find((entry) => sizeOf(entry) > 0 || (scopesReading && isHookGroup(entry.id)));
  /* Arrival opens the first problem, else the top row of the first group a person sees: on Context its largest file. */
  const firstRowKey = firstGroup
    ? scopeGroupOf(firstGroup)
      ? scopeOptionsIn(firstGroup)[0]?.key
      : optionsOf(rowsOf(tab, firstGroup.items))[0]?.item.key
    : undefined;
  const problemKey = sectionProblems[0] ? optionKeyOf(sectionProblems[0].itemKey) : null;
  /* A repaired problem keeps its row selected, so what was repaired is what is on show. */
  const [lastProblemKey, setLastProblemKey] = useState(problemKey);
  if (problemKey !== null && problemKey !== lastProblemKey) setLastProblemKey(problemKey);
  const fallbackKey =
    problemKey ??
    (holds(lastProblemKey) ? lastProblemKey : null) ??
    skipKeys[0] ??
    firstRowKey ??
    scopeOptions[0]?.key ??
    itemOptions[0]?.item.key ??
    null;
  const openedKey = openedItem === null ? null : optionKeyOf(openedItem);
  const chosenItem = openedKey ?? keptItem;
  /* A file opened from another tab is scrolled to, so the row it selected is on screen. */
  useEffect(() => {
    if (openedKey === null) return;
    const rows = listPane.current?.querySelectorAll<HTMLElement>('[data-option-key]') ?? [];
    const row = Array.from(rows).find((candidate) => candidate.dataset.optionKey === openedKey);
    /* A DOM without layout (jsdom) has no scrollIntoView. */
    if (row && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' });
  }, [openedKey]);
  /* A re-read keeps the selected row while it still exists, else selects the section's first. */
  const selectedKey = holds(chosenItem) ? chosenItem : fallbackKey;

  const focusIntent = useFocusIntent();
  const show = (key: string) => {
    setChosenItem(key);
    if (tab === 'checks') {
      setChecksStage('edit');
      setOpenHook(key);
    }
    focusIntent.focus(() =>
      document.querySelector<HTMLElement>(`[data-harness-section="${tab}"] [data-option-key="${CSS.escape(key)}"]`),
    );
  };

  const list = useFoldedList(opensDetail && selectedKey !== null, HARNESS_ROWS, { readsUnchosen: true });
  const listId = `${idPrefix}-list`;
  const listButton = listSeat
    ? createPortal(<PageListButton list={list} controls={listId} name="files" count={categories.reduce((sum, entry) => sum + sizeOf(entry), skipKeys.length)} />, listSeat)
    : null;

  const everythingAbsent = categories.every((entry) => entry.absent);
  /* The lead tells how to read the rows, so it goes where there is none. */
  const listsNothing = everythingAbsent && tab !== 'checks' && !skipShown;
  const nothingUnderFilter = !everythingAbsent && categories.every((entry) => sizeOf(entry) === 0);
  const groupLines = tab === 'checks' ? null : (
    <InfoHint label={say('info.label')} align="left" className="align-middle">
      <p className="text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{say('info.groups')}</p>
      <dl className="mt-2 flex flex-col gap-1.5 text-label">
        {categories.map((entry) => (
          <div key={entry.key}>
            <dt className="text-[color:var(--color-text-secondary)]">{t(`groups.${entry.id}`)}</dt>
            <dd className="text-[color:var(--color-text-tertiary)]">{t(`loop.groupLine.${entry.id}`)}</dd>
          </div>
        ))}
      </dl>
      {tab === 'context' && setup.codexSession ? (
        <p className="mt-3 text-label text-[color:var(--color-text-secondary)]">{say('context.limitInfo')}</p>
      ) : null}
    </InfoHint>
  );

  const headerOf = ({ key, values }: AnswerWords) => (
    <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5">
      <h2 id={titleId} data-testid="harness-answer" className="text-balance text-title leading-title font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">
        {say(`answers.${key}`, values)}
        {groupLines ? <span className="ml-2 inline-flex align-middle">{groupLines}</span> : null}
      </h2>
      {headAction}
      <p className={cn(LEAD, 'col-span-2')}>{say(`answers.lead.${tab}`)}</p>
    </header>
  );
  const header = tab === 'checks' ? null : headerOf((tab === 'context' ? contextAnswer(setup) : guardrailsAnswer(setup, scopes, scopeGroups?.get('blockingHooks') ?? null)).title);

  const skipBlock = skipShown ? (
    <SkipAskingGroup
      scopes={scopes}
      reading={scopesReading && !scopes}
      headingId={`${idPrefix}-skipAsking`}
      selectedKey={selectedKey}
      onSelect={setChosenItem}
      t={t}
    />
  ) : null;
  const skipRow = skipRowOf(skipGroup, selectedKey);
  const skipDetail = skipRow && scopes ? <SkipAskingDetail key={selectedKey} row={skipRow} scopes={scopes} headingId={DETAIL_TITLE_ID} t={t} /> : null;

  /* No agent file at all leads somewhere: an agent writes the first one, or, with none ready, setting one up. */
  const emptyKeys = EMPTY_KEYS[tab === 'context' && leavesGuidesOut(report) ? 'leftOut' : tab];
  const emptyAction = emptyKeys !== EMPTY_KEYS.context ? undefined : onAskAgent ? (
    <Button variant="primary" size="md" data-testid="harness-empty-ask" onClick={() => onAskAgent(t('emptyAskPrompt'))}>{t('emptyAsk')}</Button>
  ) : (
    <Link {...AGENTS_CHAT_ADDRESS} data-testid="harness-empty-set-up" className={buttonVariants({ variant: 'primary', size: 'md' })}>{t('emptySetUp')}</Link>
  );
  if (everythingAbsent && tab !== 'checks' && skipBlock) {
    /* The lower groups are empty; the settings above them still decide what skips asking. */
    return (
      <section data-testid="harness-section" data-harness-section={tab} aria-labelledby={titleId} className={SECTION_FILL}>
        {listButton}
        <HarnessPanes columns="opened" list={list}>
          <HarnessListPane id={listId} ref={listPane} scrollKey={scrollScope && `${scrollScope}:${tab}`}>
            {prelude}
            {header}
            <div onKeyDown={(event) => moveInPane(event, setChosenItem)} className="contents">
              {skipBlock}
            </div>
            <p className={LEAD}>{say(emptyKeys.body)}</p>
          </HarnessListPane>
          <HarnessInspector aria-labelledby={DETAIL_TITLE_ID} data-testid="harness-detail-pane" className="group/detail @container/guide-detail">
            {skipDetail ?? <p className="px-6 py-4 text-label text-[color:var(--color-text-quaternary)]">{t('sectionNone')}</p>}
          </HarnessInspector>
        </HarnessPanes>
      </section>
    );
  }

  if (listsNothing) {
    return (
      <section data-testid="harness-section" data-harness-section={tab} aria-labelledby={titleId} className={SECTION_FILL}>
        <HarnessPanes columns="single">
          <HarnessListPane>
            {prelude}
            <h2 id={titleId} className="sr-only">{say(emptyKeys.title)}</h2>
            {headAction ? <div className="grid justify-items-end">{headAction}</div> : null}
            <EmptyState title={say(emptyKeys.title)} description={say(emptyKeys.body)} action={emptyAction} />
          </HarnessListPane>
        </HarnessPanes>
      </section>
    );
  }

  const problems =
    sectionProblems.length > 0 ? (
      <section
        data-testid="harness-problems"
        aria-labelledby={`${idPrefix}-problems`}
        className="flex flex-col gap-1.5 rounded-card border border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-amber-source-a08)] px-3.5 py-2.5"
      >
        <h3 id={`${idPrefix}-problems`} className="text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-amber-source-text-a95)]">
          {t('problems.title', { count: sectionProblems.length })}
        </h3>
        <ul className="flex flex-col gap-1">
          {sectionProblems.map((problem) => (
            <ProblemLine key={problem.key} text={problemText(problem, t)} onShow={() => show(optionKeyOf(problem.itemKey))} t={t} />
          ))}
        </ul>
      </section>
    ) : null;

  /* Hooks in this computer's own settings are normal, so they are a quiet line, not a problem. */
  const outsideLine =
    outsideCount > 0 ? (
      <p data-testid="harness-outside-hooks" className="-my-1.5 flex min-w-0 flex-wrap items-center gap-x-1 text-label text-[color:var(--color-text-tertiary)]">
        <span className="min-w-0">{say('scopes.outsideHooks', { count: outsideCount })}</span>
        {outsideKey ? (
          <Button variant="ghost" size="sm" data-testid="harness-outside-show" data-shows-row="" onClick={() => show(outsideKey)} className="shrink-0">
            {say('scopes.outsideShow')}
          </Button>
        ) : null}
      </p>
    ) : null;

  /* One rule file for one tool: its row names all three counts, so a summary above would repeat them. */
  const permissionItems = (categories.find((entry) => entry.id === 'permissions')?.items ?? []).filter((item) => item.permissionCounts);
  const onePermissionFile = permissionItems.length === 1 && permissionsByTool(permissionItems).length === 1;
  const summary =
    tab === 'context' ? (
      <HarnessSessionLoad claudeBytes={setup.claudeSessionBytes} codex={setup.codexSession} filter={filter} t={t} />
    ) : tab === 'guardrails' && !onePermissionFile ? (
      <PermissionSummary items={permissionItems} t={t} />
    ) : null;

  /* Only Context's rows fill the file, readers and size columns, so only Context names them. */
  const columns =
    tab === 'context' ? (
      <div aria-hidden data-harness-columns className={cn(TABLE_COLUMNS, 'px-2.5 pb-2 text-label text-[color:var(--color-text-tertiary)]')}>
        <span>{t('table.file')}</span>
        <span>{filter === null ? t('table.readBy') : null}</span>
        <span className="text-right">{t('table.size')}</span>
      </div>
    ) : null;

  const readingLine = (
    <p data-testid="harness-scopes-reading" className="flex items-center gap-2 px-2.5 pt-3 text-label text-[color:var(--color-text-tertiary)]">
      <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-[color:var(--color-text-quaternary)] motion-reduce:animate-none" />
      {say('scopes.reading', { file: '~/.claude/settings.json · ~/.codex/hooks.json' })}
    </p>
  );

  const groupBlock = (entry: SetupCategory) => {
    const headingId = `${idPrefix}-${entry.id}`;
    const scopeGroup = scopeGroupOf(entry);
    const places = placesOf(entry);
    const size = sizeOf(entry);
    if (size === 0 && !(scopesReading && isHookGroup(entry.id))) return null;
    const rows = rowsOf(tab, entry.items);
    /* A long scripts list shows its first rows; a selection past them opens it. */
    const foldable = entry.id === 'scripts' && rows.length > SCRIPTS_SHOWN;
    const pastFold = foldable && optionsOf(rows.slice(SCRIPTS_SHOWN)).some((option) => option.item.key === selectedKey);
    const opened = !foldable || allScripts || pastFold;
    const toggle = () => {
      setAllScripts(!opened);
      /* Folding away the selected row selects the group's first, so the detail names a row in view. */
      if (opened && pastFold && rows[0]) setChosenItem(rows[0].key);
    };
    const listId = `${headingId}-list`;
    /* On Context a group whose rows all have the same readers names them once, on its own line. */
    const readers = tab === 'context' && filter === null && !scopeGroup ? sharedReaders(rows) : null;
    const first = entry.key === firstGroup?.key;
    const name = (
      <h3 id={headingId} className="flex min-w-0 items-baseline text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        <span className="min-w-0 truncate">{t(`groups.${entry.id}`)}</span>
        <span className="ml-2 tabular-nums text-[color:var(--color-text-tertiary)]">{size}</span>
      </h3>
    );
    return (
      <section key={entry.key} aria-labelledby={headingId} data-harness-group={entry.id} className="flex flex-col">
        {first ? columns : null}
        <div
          data-harness-group-line
          className={cn(
            tab === 'context' ? TABLE_COLUMNS : 'flex items-baseline gap-3',
            'border-b border-[color:var(--color-border-strong)] px-2.5 pb-2',
            first ? 'pt-0' : 'pt-8',
          )}
        >
          {name}
          {tab === 'context' ? (
            <>
              <span className="flex min-w-0 items-center overflow-hidden">
                {readers ? <HarnessToolGlyphs tools={readers} showMarks={showVendorMarks} /> : null}
              </span>
              <span />
            </>
          ) : null}
        </div>
        {places && scopes && findings ? (
          <ScopeParityList
            places={places}
            categoryId={entry.id}
            columns={tab === 'context' ? TABLE_COLUMNS : LIST_COLUMNS}
            scopes={scopes}
            findings={findings}
            reportItemOf={reportItemOf}
            selectedKey={selectedKey}
            labelledBy={headingId}
            showMarks={showVendorMarks}
            onSelect={setChosenItem}
            onExplain={onExplainScope}
            t={t}
          />
        ) : (
          <HarnessTableRows
            id={listId}
            labelledBy={headingId}
            options={optionsOf(opened ? rows : rows.slice(0, SCRIPTS_SHOWN))}
            selectedKey={selectedKey}
            problemKinds={problemKinds}
            showTools={filter === null && !readers}
            showMarks={showVendorMarks}
            allPermissions={entry.id === 'permissions' && onePermissionFile}
            columns={tab === 'context' ? TABLE_COLUMNS : LIST_COLUMNS}
            onSelect={setChosenItem}
            t={t}
          />
        )}
        {foldable ? (
          <div className="px-1 pt-1.5">
            <Button
              variant="ghost"
              size="sm"
              data-testid="harness-scripts-toggle"
              aria-expanded={opened}
              aria-controls={listId}
              onClick={toggle}
            >
              {opened ? say('checks.showFewer') : say('checks.showAll', { count: rows.length })}
            </Button>
          </div>
        ) : null}
        {scopesReading && isHookGroup(entry.id) ? readingLine : null}
      </section>
    );
  };

  const table = nothingUnderFilter ? (
    <div data-testid="harness-none-for-tool" className="flex flex-wrap items-center gap-3 py-6">
      <p className={LEAD}>{t('chip.noneForTool', { tool: filter ? AGENT_TOOL_LABELS[filter] : '' })}</p>
      <Button variant="outline" size="sm" onClick={onResetFilter}>
        {t('chip.showAll')}
      </Button>
    </div>
  ) : (
    <div data-testid="harness-items" onKeyDown={skipBlock ? undefined : (event) => moveInPane(event, setChosenItem)} className="-mx-2.5 flex flex-col">
      {categories.map(groupBlock)}
    </div>
  );

  const detailOf = (key: string | null) => {
    const scopeOption = key && scopes && findings ? scopeOptions.find((option) => option.key === key) : undefined;
    const scopeLead = scopeOption ? leadCell(scopeOption, reportItemOf) : null;
    const scopeItem = scopeLead ? reportItemOf(scopeLead) : null;
    const scopeProblem = scopeItem ? setup.problems.find((problem) => problem.itemKey === scopeItem.key) : undefined;
    const selectedItem = key ? (setup.items.get(key) ?? all.items.get(key) ?? null) : null;
    /* "Largest in its group" only where the group has another file to be larger than. */
    const selectedGroup = selectedItem ? categories.find((entry) => entry.items.some((item) => item.key === selectedItem.key)) : undefined;
    const largestIn =
      selectedItem?.bytes != null && selectedGroup && selectedGroup.items.filter((item) => item.bytes !== null).length > 1 &&
      selectedGroup.items.every((item) => item === selectedItem || (item.bytes ?? -1) < selectedItem.bytes!)
        ? t(`groups.${selectedGroup.id}`)
        : null;
    return scopeOption && scopeLead && scopes && findings ? (
      <ScopeHookDetail
        key={scopeOption.key}
        file={scopeLead.file}
        hook={scopeLead.row.hook}
        entries={scopeLead.row.entries}
        parity={
          scopeOption.tools && (scopeOption.cells.length > 1 || scopeOption.tools.length > 1)
            ? { cells: scopeOption.cells, tools: scopeOption.tools }
            : undefined
        }
        scopes={scopes}
        findings={findings}
        reportItem={scopeItem}
        action={scopeProblem ? <AskForFix fix={problemFix(scopeProblem, all, report)} onAskAgent={onAskAgent} t={t} /> : undefined}
        headingId={DETAIL_TITLE_ID}
        onExplain={onExplainScope}
        t={t}
      />
    ) : selectedItem ? (
      <SetupItemDetail
        key={selectedItem.key}
        item={selectedItem}
        report={report}
        problem={setup.problems.find((problem) => problem.itemKey === selectedItem.key) ?? null}
        current
        largestIn={largestIn}
        headingId={DETAIL_TITLE_ID}
        showVendorMarks={showVendorMarks}
        onAskAgent={onAskAgent}
        experiments={tab === 'context' ? experiments : null}
        renderDocument={renderDocument}
        scrollScope={scrollScope}
        t={t}
      />
    ) : (
      <p className="px-6 py-4 text-label text-[color:var(--color-text-quaternary)]">{t('sectionNone')}</p>
    );
  };
  const detail = skipDetail ?? detailOf(selectedKey);

  if (tab === 'checks') {
    const hooks = categories.find((entry) => entry.id === 'hooks');
    const editSections = categories.filter((entry) => sizeOf(entry) > 0).map((entry): EditSection => {
      const group = scopeGroupOf(entry);
      const id = entry.id === 'hooks' ? 'hooks' : 'otherHooks';
      if (group && scopes && findings) {
        return {
          id,
          hooks: scopeRowCells({ group, scopes, findings, reportItems: all.items, t }).map(({ key, ...cells }) => ({ id: key, ...cells, detail: () => detailOf(key) })),
          notes: <ScopeFileNotes group={group} categoryId={entry.id} scopes={scopes} findings={findings} t={t} />,
        };
      }
      return {
        id,
        hooks: entry.items.map((item) => ({
          id: item.key,
          name: shortLabel(item.label),
          file: item.namedBy ?? item.path,
          when: item.events ? eventMoments(item.events, say) : '',
          title: item.path,
          marks: item.hookStatus && item.hookStatus !== 'wired' ? <ItemStatus item={item} oneLine t={t} /> : null,
          detail: () => detailOf(item.key),
        })),
        notes: null,
      };
    });
    return (
      <ChecksPathView
        report={report}
        header={(path: ChecksPath) => headerOf(checksAnswer(setup, path, 0).title)}
        prelude={prelude}
        notices={problems}
        titleId={titleId}
        edit={{
          sections: editSections,
          lead: <>{outsideLine}{nothingUnderFilter ? table : null}</>,
          reading: scopesReading ? readingLine : null,
          count: hooks ? sizeOf(hooks) : 0,
          empty: everythingAbsent && !scopesReading,
          openKey: openedKey ?? openHook,
          onOpen: (key) => {
            setOpenedItem(null);
            setChecksStage('edit');
            setOpenHook(key);
          },
        }}
        everyTool={filter !== null}
        stage={openedKey === null ? checksStage : 'edit'}
        onStage={(stage) => {
          setOpenedItem(null);
          setChecksStage(stage);
        }}
        onAskAgent={onAskAgent}
        pushTimesRead={scopes?.pushTimes}
        missedPlace={missedPlace}
        scrollKey={scrollScope && `${scrollScope}:${tab}`}
        say={say}
      />
    );
  }

  return (
    <section data-testid="harness-section" data-harness-section={tab} aria-labelledby={titleId} className={SECTION_FILL}>
      {listButton}
      <HarnessPanes columns="opened" list={list}>
        <HarnessListPane id={listId} ref={listPane} scrollKey={scrollScope && `${scrollScope}:${tab}`}>
          {prelude}
          {header}
          {skipBlock ? (
            /* One pane, one set of options: arrows cross from these rows into the groups below. */
            <div onKeyDown={(event) => moveInPane(event, setChosenItem)} className="contents">
              {skipBlock}
              {outsideLine}
              {problems}
              {summary}
              {table}
            </div>
          ) : (
            <>
              {outsideLine}
              {problems}
              {summary}
              {table}
            </>
          )}
        </HarnessListPane>
        <HarnessInspector aria-labelledby={DETAIL_TITLE_ID} data-testid="harness-detail-pane" className="group/detail @container/guide-detail">
          {detail}
        </HarnessInspector>
      </HarnessPanes>
    </section>
  );
}

function ProblemLine({ text, onShow, t }: { text: string; onShow: (() => void) | null; t: TranslateFn }) {
  return (
    <li className="flex min-w-0 items-center justify-between gap-3">
      <span className="min-w-0 break-words text-body text-[color:var(--color-text-primary)]">{text}</span>
      {onShow ? (
        <Button variant="ghost" size="sm" data-testid="harness-problem-show" data-shows-row="" onClick={onShow} className="shrink-0">
          {t('problems.show')}
        </Button>
      ) : null}
    </li>
  );
}

function PermissionSummary({ items, t }: { items: readonly SetupItem[]; t: TranslateFn }): ReactNode {
  const rows = permissionsByTool(items);
  if (rows.length === 0) return null;
  return (
    <div data-testid="harness-permission-summary" className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2 text-label">
      {rows.map(([tool, counts]) => (
        <div key={tool} className="col-span-2 grid grid-cols-subgrid items-center">
          <span className="whitespace-nowrap text-[color:var(--color-text-tertiary)]">{AGENT_TOOL_LABELS[tool]}</span>
          <span className="flex min-w-0 flex-col gap-1">
            <HarnessPermissionBar counts={counts} hideZero={false} t={t} />
          </span>
        </div>
      ))}
    </div>
  );
}
