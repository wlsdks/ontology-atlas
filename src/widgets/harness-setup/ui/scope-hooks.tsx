import type { ReactNode } from 'react';
import { CircleHelp, Info } from 'lucide-react';

import { AGENT_TOOL_LABELS } from '@/entities/agent-files';
import {
  ScopePath,
  SCOPE_NAMES,
  scopeHookKey,
  type ScopeFinding,
  type ScopeFindings,
} from '@/entities/agent-scopes';
import { cn } from '@/shared/lib/cn';
import type { HarnessScopes, ScopeFile, ScopeHook, ScopeTool } from '@/shared/lib/harness-scopes/tauri-harness-scopes';
import { Disclosure, RowButton } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { hookSentence, joinedMatcher } from '../lib/hook-sentence';
import type { SetupGroupId, SetupItem } from '../model/harness-setup';
import {
  displayPath,
  hookTitle,
  isPlainScriptCall,
  reportItemFor,
  rowTags,
  scopeOptionKey,
  type ParityCell,
  type ParityPlace,
  type ParityRow,
  type ScopeHookGroup,
  type ScopeHookRow,
  type ScopeRowHeading,
  type ScopeRowTag,
} from '../model/scope-hook-groups';
import { excerptWindow, ExcerptFooter } from './HarnessExcerpt';
import { Breakable, BREAKABLE } from './Breakable';
import { HarnessToolGlyphs } from './HarnessToolGlyphs';
import { WarningBadge } from './HarnessItemList';
import { Fact, ItemStatus, NEUTRAL_BADGE, type TranslateFn } from './harness-setup-item';
import { InspectorLayout } from './harness-panes';

/** Asks the page to open "Where settings live" on one tool's scope row. */
export type ExplainScope = (tool: ScopeTool, row: string) => void;

const NOTE = 'text-pretty text-label text-[color:var(--color-text-tertiary)]';
const BODY = 'text-pretty text-body text-[color:var(--color-text-primary)]';

/** Claude Code's own scope name; the list and the detail say it in plain words, the link to its explanation keeps it. */
function scopeName(file: ScopeFile): string {
  return SCOPE_NAMES[file.scope];
}

/** The message key a file's scope is named by in plain words; a picked file is its own. */
function scopeWords(file: ScopeFile): string {
  return file.picked ? 'picked' : file.scope;
}

/**
 * A row's entries written out from the allow-listed fields Rust returns, in the file's own shape.
 * It is never the file's text: `env`, headers, prompts and unknown keys never reach the page.
 */
function entryExcerpt(entries: readonly ScopeHook[]): string {
  const groups = entries.map((hook) => {
    const handler: Record<string, string | number> = {};
    if (hook.kind !== 'other') handler.type = hook.kind;
    if (hook.command !== null) handler.command = hook.command;
    if (hook.timeoutSeconds !== null) handler.timeout = hook.timeoutSeconds;
    return { ...(hook.matcher !== null ? { matcher: hook.matcher } : {}), hooks: [handler] };
  });
  return `${JSON.stringify(entries[0]?.event ?? '')}: ${JSON.stringify(groups, null, 2)}`;
}

/** The event and every matcher of a row as the settings file writes them, for its title. */
function rawWhen(entries: readonly ScopeHook[]): string {
  const matchers = entries.flatMap((hook) => (hook.matcher ? [hook.matcher] : []));
  return [entries[0]?.event ?? '', ...new Set(matchers)].join(' ');
}

/** The folder most of a file's rows run their scripts from; a row names its folder only when it differs. */
function commonFolder(folders: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const folder of folders) counts.set(folder, (counts.get(folder) ?? 0) + 1);
  let best = '';
  let most = 0;
  for (const [folder, count] of counts) {
    if (count > most) [best, most] = [folder, count];
  }
  return best;
}

const EXCERPT_TEXT =
  'whitespace-pre-wrap [overflow-wrap:anywhere] rounded-card bg-[color:var(--color-overlay-1)] px-4 py-3 font-mono text-label text-[color:var(--color-text-secondary)]';

/** The hook's entry as its settings file holds it, `EXCERPT_ROWS` lines from its command up. */
function EntryExcerpt({ path, text, note, t }: { path: string; text: string; note: string; t: TranslateFn }) {
  const lines = text.split('\n');
  const window = excerptWindow(lines.length, lines.findIndex((line) => line.includes('"command"')) - 3);
  return (
    <figure data-testid="scope-hook-excerpt" aria-label={path} className="mt-2 flex flex-col gap-2">
      <pre className={EXCERPT_TEXT}>{lines.slice(window.start, window.end).join('\n')}</pre>
      <ExcerptFooter
        window={window}
        total={lines.length}
        title={path}
        renderWhole={() => <pre className={EXCERPT_TEXT}>{text}</pre>}
        t={t}
      />
      <p className={NOTE}>{note}</p>
    </figure>
  );
}

/** A script path as a person reads it: without Claude Code's `$CLAUDE_PROJECT_DIR` prefix. */
function readableScript(title: string): string {
  return title.replace(/^\$\{?CLAUDE_PROJECT_DIR(?::-\.)?\}?\//, '');
}

/** The script's file name, and the folder it sits in when the command names one. */
function splitTitle(title: string): { name: string; folder: string } {
  const cut = Math.max(title.lastIndexOf('/'), title.lastIndexOf('\\'));
  return cut > 0 ? { name: title.slice(cut + 1), folder: title.slice(0, cut) } : { name: title, folder: '' };
}

/** Who a file's hooks reach, in the words of `scopes.reach`. */
function reachKey(file: ScopeFile): string {
  if (file.picked) return 'picked';
  if (file.scope === 'project' && file.tool === 'codex') return 'projectCodex';
  return file.scope;
}

/** A Local file Git could commit is no longer only this person's: the note says so instead. */
function reachNoteKey(file: ScopeFile, scopes: HarnessScopes): string {
  const local = scopes.localFileGit;
  if (!file.picked && file.scope === 'local' && local && (local.tracked || !local.ignored)) return 'scopes.git.localTracked';
  return `scopes.reach.${reachKey(file)}.note`;
}

const VARIABLE: Readonly<Record<ScopeTool, string>> = { 'claude-code': 'CLAUDE_CONFIG_DIR', codex: 'CODEX_HOME' };

function FindingLine({ finding, scopes, t }: { finding: ScopeFinding; scopes: HarnessScopes; t: TranslateFn }) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const text =
    finding.kind === 'tool-gap' ?
      say('scopes.finding.toolGap', { toolA: AGENT_TOOL_LABELS[finding.blocking], toolB: AGENT_TOOL_LABELS[finding.unblocked] })
    : finding.kind === 'all-off' ?
      finding.fileId === 'claude-managed' ? say('scopes.finding.allOffManaged', { file: displayPath(finding.path, scopes) })
      : finding.folder ?
        say('scopes.finding.allOffFolder', { file: displayPath(finding.path, scopes), folder: displayPath(finding.folder, scopes) })
      : say('scopes.finding.allOff', { file: displayPath(finding.path, scopes) })
    : finding.kind === 'managed-only' ? say('scopes.finding.managedOnly', { count: finding.skippedCount })
    : finding.kind === 'local-tracked' ? say('scopes.finding.localTracked', { file: displayPath(finding.path, scopes) })
    : finding.kind === 'worktree-local' ?
      say('scopes.finding.worktreeLocal', {
        folder: finding.folder,
        mainFile: displayPath(finding.readFile, scopes),
        file: displayPath(finding.unusedFile, scopes),
      })
    : finding.kind === 'codex-inline' ?
      say('scopes.finding.codexInline', { file: displayPath(finding.path, scopes), events: finding.events.join(', ') })
    : null;
  if (!text) return null;
  return (
    <p data-scope-finding={finding.kind} className={cn('flex gap-2', NOTE)}>
      <Info size={ICON_SIZE.sm} aria-hidden className="mt-0.5 shrink-0 text-[color:var(--color-text-quaternary)]" />
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}

function findingsOfFile(file: ScopeFile, findings: ScopeFindings): ScopeFinding[] {
  return findings.lines.filter(
    (finding) =>
      ((finding.kind === 'all-off' || finding.kind === 'codex-inline') && finding.fileId === file.id) ||
      ((finding.kind === 'local-tracked' || finding.kind === 'worktree-local') && file.id === 'claude-local') ||
      (finding.kind === 'codex-inline' && finding.fileId === 'codex-user-config' && file.id === 'codex-user') ||
      (finding.kind === 'codex-inline' && finding.fileId === 'codex-project-config' && file.id === 'codex-project'),
  );
}

function FileNotes({ file, scopes, t }: { file: ScopeFile; scopes: HarnessScopes; t: TranslateFn }) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  if (file.status === 'invalid') {
    return <p data-scope-file-note="invalid" className={cn('pt-0.5', NOTE)}>{say('scopes.now.invalid', { file: displayPath(file.path, scopes) })}</p>;
  }
  if (file.status === 'unreadable') {
    const reason = file.failure ?? 'io';
    const reasonKey = `scopes.reason.${reason.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}`;
    return (
      <p data-scope-file-note="unreadable" className={cn('pt-0.5', NOTE)}>
        {say('scopes.now.unreadable', { file: displayPath(file.path, scopes), reason: say(reasonKey) })}
      </p>
    );
  }
  const shown = file.hooks.length;
  return (
    <>
      {file.hooksTruncated > 0 ? (
        <p data-scope-file-note="truncated" className={cn('pt-0.5', NOTE)}>
          {say('scopes.now.truncated', { shown, total: shown + file.hooksTruncated })}
        </p>
      ) : null}
      {file.unknownEvents > 0 ? (
        <p data-scope-file-note="unknown-events" className={cn('pt-0.5', NOTE)}>
          {say('scopes.now.unknownEvents', { count: file.unknownEvents })}
        </p>
      ) : null}
    </>
  );
}

/** The two-files message key for a row tag: the whole row, or only the tools `part` names. */
function twoFilesKey(tag: Extract<ScopeRowTag, { kind: 'two-files' }>, suffix: '' | 'Hint'): string {
  return `scopes.tag.${tag.tool === 'codex' ? 'twoFilesCodex' : 'twoFilesClaude'}${tag.part ? 'Part' : ''}${suffix}`;
}

function HookTags({ tags, t }: { tags: readonly ScopeRowTag[]; t: TranslateFn }) {
  const say = t as unknown as (key: string, values?: Record<string, string>) => string;
  const labels = [
    ...tags.map((tag) =>
      tag.kind === 'work-status' ? ['work-status', say('scopes.tag.workStatus')]
      : ['two-files', say(twoFilesKey(tag, ''), { tools: tag.part?.join(', ') ?? '' })],
    ),
  ];
  if (labels.length === 0) return null;
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      {labels.map(([key, text]) => (
        <span key={key} data-scope-tag={key} className={badgeClass({ shape: 'tag', className: cn('whitespace-nowrap', NEUTRAL_BADGE) })}>
          {text}
        </span>
      ))}
    </span>
  );
}

/** The files a heading line names: one settings file, or every file of a place whose rows merge tools. */
interface HeadingPlace {
  key: string;
  words: string;
  headings: readonly ScopeRowHeading[];
  /** A place whose rows merge tools counts those rows, not each file's. */
  rows?: readonly ParityRow[];
}

function singleFilePlace(heading: ScopeRowHeading): HeadingPlace {
  return { key: heading.file.id, words: scopeWords(heading.file), headings: [heading] };
}

/**
 * A place's heading on one line: who it reaches in words, which opens "Where settings live" on its
 * scope, the tools, and the files' paths at the right. It stays in view while its rows scroll.
 */
function ScopePlaceHeading({
  place,
  scopes,
  findings,
  first,
  showMarks,
  onExplain,
  t,
}: {
  place: HeadingPlace;
  scopes: HarnessScopes;
  findings: ScopeFindings;
  /** Right under the section heading, which already leaves room above it. */
  first: boolean;
  showMarks: boolean;
  onExplain?: ExplainScope;
  t: TranslateFn;
}) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const files = place.headings.map((heading) => heading.file);
  const lead = files[0]!;
  const tools = [...new Set(files.map((file) => file.tool))];
  const name = say(`scopes.group.${place.words}`);
  const count = place.rows?.length ?? place.headings.reduce((sum, heading) => sum + heading.hooks.length, 0);
  return (
    <div
      data-scope-heading={place.key}
      className={cn(
        'sticky -top-4 z-[1] flex flex-col gap-px bg-[color:var(--color-canvas)] px-2.5 pb-1 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-2 before:bg-[color:var(--color-canvas)]',
        first ? 'pt-3' : 'pt-4',
      )}
    >
      <div className="flex min-h-5 min-w-0 items-center gap-x-2">
        {onExplain ? (
          <button
            type="button"
            title={say('scopes.help', { scope: scopeName(lead) })}
            data-scope-explain={lead.id}
            onClick={() => onExplain(lead.tool, lead.picked ? lead.id : lead.scope)}
            className={controlClass({
              shape: 'link',
              hoverInk: 'strong',
              className: 'shrink-0 whitespace-nowrap text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)] underline decoration-dotted decoration-[color:var(--color-text-quaternary)] underline-offset-4',
            })}
          >
            {name}
          </button>
        ) : (
          <span className="shrink-0 whitespace-nowrap text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">{name}</span>
        )}
        <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-label text-[color:var(--color-text-tertiary)]">
          {showMarks ? <HarnessToolGlyphs tools={tools} showMarks /> : null}
          {/* Several tools' marks name themselves; their names in words would crowd out the paths. */}
          {showMarks && tools.length > 1 ? null : (
            <span aria-hidden={showMarks || undefined}>{tools.map((tool) => AGENT_TOOL_LABELS[tool]).join(' · ')}</span>
          )}
        </span>
        <ScopePath
          path={files.map((file) => displayPath(file.path, scopes)).join(' · ')}
          className="ml-auto min-w-0 justify-end text-label text-[color:var(--color-text-tertiary)]"
        />
        {count > 0 ? <span className="sr-only">{say('sectionTotal', { count })}</span> : null}
      </div>
      {files.map((file) => (
        <FileNotes key={file.id} file={file} scopes={scopes} t={t} />
      ))}
      {files.flatMap((file) =>
        findingsOfFile(file, findings).map((finding) => <FindingLine key={`${file.id}:${finding.kind}`} finding={finding} scopes={scopes} t={t} />),
      )}
    </div>
  );
}

function placeLabel(place: HeadingPlace, scopes: HarnessScopes, say: (key: string) => string): string {
  const files = place.headings.map((heading) => heading.file);
  return [
    say(`scopes.group.${place.words}`),
    [...new Set(files.map((file) => AGENT_TOOL_LABELS[file.tool]))].join(', '),
    files.map((file) => displayPath(file.path, scopes)).join(', '),
  ].join(' · ');
}

/** Findings a hook list names above its headings: a tool that blocks what another does not, managed-only. */
function listFindings(findings: ScopeFindings, categoryId: SetupGroupId): ScopeFinding[] {
  return findings.lines.filter(
    (finding) => (finding.kind === 'tool-gap' && categoryId === 'blockingHooks') || finding.kind === 'managed-only',
  );
}

/** Pane 2 of a hook category: every settings file's hooks under its heading, the repository's first. */
export function ScopeHookList({
  group,
  categoryId,
  scopes,
  findings,
  reportItems,
  selectedKey,
  labelledBy,
  showMarks,
  onSelect,
  onExplain,
  t,
}: {
  group: ScopeHookGroup;
  categoryId: SetupGroupId;
  scopes: HarnessScopes;
  findings: ScopeFindings;
  reportItems: ReadonlyMap<string, SetupItem>;
  selectedKey: string | null;
  labelledBy: string;
  /** False keeps each tool's name and leaves out its logo. */
  showMarks: boolean;
  onSelect: (key: string) => void;
  onExplain?: ExplainScope;
  t: TranslateFn;
}) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const lines = listFindings(findings, categoryId);
  return (
    <div data-testid="scope-hook-list" className="flex flex-col gap-2">
      {lines.map((finding) => (
        <FindingLine key={finding.kind} finding={finding} scopes={scopes} t={t} />
      ))}
      <div className="flex flex-col">
        {group.headings.map((heading, index) => {
          const headingId = `${labelledBy}-${heading.file.id}`;
          const rows = heading.rows.map((row) => {
            const path = readableScript(displayPath(hookTitle(row.hook), scopes));
            return { row, path, ...splitTitle(path) };
          });
          const shared = commonFolder(rows.map(({ folder }) => folder));
          return (
            <section key={heading.file.id} aria-labelledby={headingId} data-scope-section={scopeWords(heading.file)} className="flex flex-col">
              <span id={headingId} className="sr-only">
                {placeLabel(singleFilePlace(heading), scopes, say)}
              </span>
              <ScopePlaceHeading
                place={singleFilePlace(heading)}
                scopes={scopes}
                findings={findings}
                first={index === 0 && lines.length === 0}
                showMarks={showMarks}
                onExplain={onExplain}
                t={t}
              />
              {rows.length > 0 ? (
                <ul role="listbox" aria-labelledby={headingId} className="flex flex-col">
                  {rows.map(({ row, path, name, folder }) => (
                    <ScopeHookRowItem
                      key={scopeOptionKey(heading.file, row.hook)}
                      file={heading.file}
                      row={row}
                      path={path}
                      name={name}
                      folder={folder === shared ? '' : folder}
                      scopes={scopes}
                      findings={findings}
                      reportItems={reportItems}
                      selectedKey={selectedKey}
                      onSelect={onSelect}
                      t={t}
                    />
                  ))}
                </ul>
              ) : null}
            </section>
          );
        })}
      </div>
      <p className="sr-only">{say('sectionTotal', { count: group.count })}</p>
    </div>
  );
}

/** The cell a parity row's detail opens on: a cell whose script is missing, else the first. */
export function leadCell(row: ParityRow, reportItemOf: (cell: ParityCell) => SetupItem | null): ParityCell {
  return row.cells.find((cell) => reportItemOf(cell)?.hookStatus === 'missing') ?? row.cells[0]!;
}

/**
 * Pane 2 of a hook category on Context and Guardrails: one row per script, the tools that run it in
 * the readers column and a dashed plate for a tool of the place that does not, under one heading per
 * place, so this computer's own hooks stay apart from the repository's.
 */
export function ScopeParityList({
  places,
  categoryId,
  columns,
  scopes,
  findings,
  reportItemOf,
  selectedKey,
  labelledBy,
  showMarks,
  onSelect,
  onExplain,
  t,
}: {
  places: readonly ParityPlace[];
  categoryId: SetupGroupId;
  /** The section's row grid: name, readers, warning. */
  columns: string;
  scopes: HarnessScopes;
  findings: ScopeFindings;
  reportItemOf: (cell: ParityCell) => SetupItem | null;
  selectedKey: string | null;
  labelledBy: string;
  showMarks: boolean;
  onSelect: (key: string) => void;
  onExplain?: ExplainScope;
  t: TranslateFn;
}) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const lines = listFindings(findings, categoryId);
  const absentLabel = (tool: string) => say('scopes.parity.absent', { tool: AGENT_TOOL_LABELS[tool as ScopeTool] });
  return (
    <div data-testid="scope-hook-list" className="flex flex-col gap-2">
      {lines.map((finding) => (
        <FindingLine key={finding.kind} finding={finding} scopes={scopes} t={t} />
      ))}
      <div className="flex flex-col">
        {places.map((place, index) => {
          const headingId = `${labelledBy}-${place.key.replace(/[^a-z0-9-]/gi, '-')}`;
          return (
            <section key={place.key} aria-labelledby={headingId} data-scope-section={place.words} className="flex flex-col">
              <span id={headingId} className="sr-only">
                {placeLabel(place, scopes, say)}
              </span>
              <ScopePlaceHeading
                place={place}
                scopes={scopes}
                findings={findings}
                first={index === 0 && lines.length === 0}
                showMarks={showMarks}
                onExplain={onExplain}
                t={t}
              />
              {place.rows.length > 0 ? (
                <ul role="listbox" aria-labelledby={headingId} className="flex flex-col">
                  {place.rows.map((row) => (
                    <ParityRowItem
                      key={row.key}
                      row={row}
                      tools={place.tools}
                      columns={columns}
                      scopes={scopes}
                      findings={findings}
                      reportItemOf={reportItemOf}
                      selected={row.key === selectedKey}
                      showMarks={showMarks}
                      absentLabel={absentLabel}
                      onSelect={onSelect}
                      t={t}
                    />
                  ))}
                </ul>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function ParityRowItem({
  row,
  tools,
  columns,
  scopes,
  findings,
  reportItemOf,
  selected,
  showMarks,
  absentLabel,
  onSelect,
  t,
}: {
  row: ParityRow;
  tools: readonly ScopeTool[];
  columns: string;
  scopes: HarnessScopes;
  findings: ScopeFindings;
  reportItemOf: (cell: ParityCell) => SetupItem | null;
  selected: boolean;
  showMarks: boolean;
  absentLabel: (tool: string) => string;
  onSelect: (key: string) => void;
  t: TranslateFn;
}) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const lead = leadCell(row, reportItemOf);
  const { hook } = lead.row;
  const entries = row.cells.flatMap((cell) => cell.row.entries);
  const path = readableScript(displayPath(hookTitle(hook), scopes));
  const sentence = hookSentence(hook.event, joinedMatcher(entries.map((entry) => entry.matcher)), hook.async === true);
  const tags = row.cells.flatMap((cell) => rowTags(cell.row.entries, (entry) => findings.tags.get(scopeHookKey(cell.file.id, entry)) ?? []));
  const item = reportItemOf(lead);
  const missing = item?.hookStatus === 'missing' ? item : null;
  const present = new Set(row.cells.map((cell) => cell.file.tool));
  const rawTitle = row.cells.map((cell) => `${AGENT_TOOL_LABELS[cell.file.tool]}: ${rawWhen(cell.row.entries)}`).join('\n');
  return (
    <li role="none" className="border-b border-[color:var(--color-border-soft)]">
      <RowButton
        role="option"
        aria-selected={selected}
        tabIndex={selected ? 0 : -1}
        data-option-key={row.key}
        data-scope-hook={row.key}
        data-scope-tools={[...present].join(' ')}
        active={selected}
        hoverSurface="lift"
        size="md"
        onClick={() => onSelect(row.key)}
        title={`${path}\n${rawTitle}`}
        className={cn(columns, 'w-full')}
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={cn('min-w-0 shrink truncate font-mono text-body', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
            {splitTitle(path).name}
          </span>
          <span data-hook-when className="min-w-0 shrink-[2] truncate text-label text-[color:var(--color-text-tertiary)]">
            {say(`scopes.whenShort.${sentence.key}`, sentence.values)}
          </span>
          <HookTags tags={dedupeTags(tags)} t={t} />
        </span>
        <span className="flex min-w-0 items-center overflow-hidden">
          <HarnessToolGlyphs
            tools={tools}
            showMarks={showMarks}
            absent={{ tools: tools.filter((tool) => !present.has(tool)), label: absentLabel }}
          />
        </span>
        <span className="flex justify-end">
          {missing ? <WarningBadge warning={{ key: 'missing', text: t('hookMissing') }} /> : null}
        </span>
      </RowButton>
    </li>
  );
}

/** One tag per kind across a row's tools, as one tool's row already shows them. */
function dedupeTags(tags: readonly ScopeRowTag[]): ScopeRowTag[] {
  const seen = new Set<string>();
  return tags.filter((tag) => {
    const key = tag.kind === 'two-files' ? `${tag.kind}:${tag.tool}` : tag.kind;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * One script on one line: its name, when it runs in a few plain words, a missing script or a tag,
 * and its folder when the file's other rows run from elsewhere. The event and matchers as written
 * are its title and wait in the detail.
 */
function ScopeHookRowItem({
  file,
  row,
  path,
  name,
  folder,
  scopes,
  findings,
  reportItems,
  selectedKey,
  onSelect,
  t,
}: {
  file: ScopeFile;
  row: ScopeHookRow;
  path: string;
  name: string;
  folder: string;
  scopes: HarnessScopes;
  findings: ScopeFindings;
  reportItems: ReadonlyMap<string, SetupItem>;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  t: TranslateFn;
}) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const { hook, entries } = row;
  const key = scopeOptionKey(file, hook);
  const selected = key === selectedKey;
  const item = reportItemFor(file, hook, scopes, reportItems);
  const tags = rowTags(entries, (entry) => findings.tags.get(scopeHookKey(file.id, entry)) ?? []);
  const sentence = hookSentence(hook.event, joinedMatcher(entries.map((entry) => entry.matcher)), hook.async === true);
  const when = say(`scopes.whenShort.${sentence.key}`, sentence.values);
  return (
    <li role="none" className="border-b border-[color:var(--color-border-soft)]">
      <RowButton
        role="option"
        aria-selected={selected}
        tabIndex={selected ? 0 : -1}
        data-option-key={key}
        data-scope-hook={key}
        data-scope-entries={entries.length}
        active={selected}
        hoverSurface="lift"
        size="md"
        onClick={() => onSelect(key)}
        title={`${path}\n${rawWhen(entries)}`}
        className="w-full"
      >
        <span className={cn('min-w-0 shrink truncate font-mono text-body', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
          {name}
        </span>
        <span data-hook-when className="min-w-0 shrink-[2] truncate text-label text-[color:var(--color-text-tertiary)]">
          {when}
        </span>
        {/* A script on disk needs no mark; only a missing or unresolved script does. */}
        {item && item.hookStatus !== 'wired' ? <ItemStatus item={{ ...item, approvalGate: undefined }} oneLine t={t} /> : null}
        <HookTags tags={tags} t={t} />
        {folder ? <ScopePath path={folder} title={path} className="ml-auto min-w-0 max-w-[45%] shrink-[3] text-label text-[color:var(--color-text-tertiary)]" /> : null}
      </RowButton>
    </li>
  );
}

/** What the detail can say about the script a hook runs: on disk, missing, or not checkable from here. */
function ScriptFact({ hook, reportItem, scopes, t }: { hook: ScopeHook; reportItem: SetupItem | null; scopes: HarnessScopes; t: TranslateFn }) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  if (hook.kind !== 'command' || !hook.command) return <p className={NOTE}>{say('scopes.tag.typeOnly', { type: hook.kind })}</p>;
  const status = reportItem?.hookStatus ?? 'unresolved';
  const script = readableScript(displayPath(hookTitle(hook), scopes));
  return (
    <div data-scope-script={status} className="flex flex-col gap-1">
      {status === 'missing' ? (
        <p className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-amber-source-text-a95)]">{say('scopes.script.missing')}</p>
      ) : (
        <p className={cn(BODY, 'font-[var(--font-weight-emphasis)]')}>{say(status === 'wired' ? 'scopes.script.present' : 'scopes.script.unchecked')}</p>
      )}
      <p className={NOTE}>{say(status === 'wired' ? 'hookWiredHint' : status === 'missing' ? 'hookMissingHint' : 'loop.chainUnchecked')}</p>
      <p className={cn('font-mono text-label text-[color:var(--color-text-tertiary)]', BREAKABLE)}>
        <Breakable text={script} />
      </p>
      {isPlainScriptCall(hook.command) ? null : (
        <div data-scope-command className="mt-2 flex flex-col gap-1">
          <p className={cn(BODY, 'font-[var(--font-weight-emphasis)]')}>{say('scopes.script.command')}</p>
          <p className={NOTE}>{say('scopes.script.commandHint')}</p>
          <p className={cn('font-mono text-label text-[color:var(--color-text-secondary)]', BREAKABLE)}>
            <Breakable text={hook.command} />
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Each tool of a merged row: the settings file and the event with every matcher as that file writes
 * them, or that the tool does not call the script.
 */
function ToolEntries({
  lead,
  parity,
  scopes,
  t,
}: {
  /** The hook the detail is titled by: a cell names its command only when it differs. */
  lead: ScopeHook;
  parity: { cells: readonly ParityCell[]; tools: readonly ScopeTool[] };
  scopes: HarnessScopes;
  t: TranslateFn;
}) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  /* Only a PreToolUse answer can stop the action, and only when the hook is waited for. */
  const modeOf = (hook: ScopeHook) => (hook.event !== 'PreToolUse' ? null : hook.async === true ? 'alongside' : 'blocks');
  return (
    <ul data-scope-tool-entries className="flex flex-col gap-2">
      {parity.tools.map((tool) => {
        const cells = parity.cells.filter((cell) => cell.file.tool === tool);
        return (
          <li key={tool} data-scope-tool-entry={tool} className="flex min-w-0 flex-col gap-0.5">
            <span className="text-body text-[color:var(--color-text-primary)]">{AGENT_TOOL_LABELS[tool]}</span>
            {cells.length === 0 ? (
              <span className={NOTE}>{say('scopes.parity.notCalled')}</span>
            ) : (
              cells.map((cell) => {
                const { hook } = cell.row;
                const mode = modeOf(hook);
                return (
                  <span key={cell.file.id} data-scope-tool-cell={cell.file.id} className="flex min-w-0 flex-col">
                    <span className={cn('font-mono text-label text-[color:var(--color-text-secondary)]', BREAKABLE)}>
                      <Breakable text={rawWhen(cell.row.entries)} />
                    </span>
                    {hook.command !== null && hook.command !== lead.command ? (
                      <span data-scope-tool-command className={cn('font-mono text-label text-[color:var(--color-text-secondary)]', BREAKABLE)}>
                        <Breakable text={hook.command} />
                      </span>
                    ) : null}
                    {mode ? (
                      <span data-scope-tool-mode={mode} className={NOTE}>
                        {say(`scopes.parity.mode.${mode}`)}
                      </span>
                    ) : null}
                    <span className={cn('font-mono text-label text-[color:var(--color-text-tertiary)]', BREAKABLE)}>
                      <Breakable text={displayPath(cell.file.path, scopes)} />
                    </span>
                  </span>
                );
              })
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Pane 3 for one hook row from any settings file. Its first sentence says when the hook runs and
 * what its answer does, then who it reaches and whether its script is on disk; the event, every
 * matcher, the file and the entries as written wait in "Show the settings as written".
 */
export function ScopeHookDetail({
  file,
  hook,
  entries = [hook],
  scopes,
  findings,
  reportItem,
  headingId,
  action,
  parity,
  onExplain,
  t,
}: {
  file: ScopeFile;
  hook: ScopeHook;
  /** Every entry the row stands for, `hook` first. */
  entries?: readonly ScopeHook[];
  /** A merged row's every tool: the files that run its script and the tools of its place that do not. */
  parity?: { cells: readonly ParityCell[]; tools: readonly ScopeTool[] };
  scopes: HarnessScopes;
  findings: ScopeFindings;
  reportItem: SetupItem | null;
  headingId: string;
  action?: ReactNode;
  onExplain?: ExplainScope;
  t: TranslateFn;
}) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const tags = rowTags(entries, (entry) => findings.tags.get(scopeHookKey(file.id, entry)) ?? []);
  const agent = AGENT_TOOL_LABELS[file.tool];
  const sentence = hookSentence(hook.event, joinedMatcher(entries.map((entry) => entry.matcher)), hook.async === true);
  const matchers = [...new Set(entries.flatMap((entry) => (entry.matcher ? [entry.matcher] : [])))];
  const reach = reachKey(file);
  const others = (tag: ScopeRowTag) => (tag.kind === 'two-files' ? tag.otherPaths.map((path) => displayPath(path, scopes)) : []);
  const notes = [
    ...(file.tool === 'codex' ? [{ key: 'approval', text: say('hookApprovalGateHint') }] : []),
    ...tags.map((tag) => ({
      key: tag.kind,
      text:
        tag.kind === 'work-status' ?
          say('scopes.tag.workStatusHint')
        : say(twoFilesKey(tag, 'Hint'), {
            files: [displayPath(file.path, scopes), ...others(tag)].join(', '),
            tools: tag.part?.join(', ') ?? '',
          }),
    })),
  ];
  const settingsPath = displayPath(file.path, scopes);
  return (
    <InspectorLayout
      data-testid="scope-hook-detail"
      data-scope-hook={scopeOptionKey(file, hook)}
      bodyClassName=""
      head={
        <div data-detail-head className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2 id={headingId} className={cn('font-mono text-body-lg text-[color:var(--color-text-primary)]', BREAKABLE)}>
              <Breakable text={splitTitle(readableScript(displayPath(hookTitle(hook), scopes))).name} />
            </h2>
            <p data-scope-source className="text-label text-[color:var(--color-text-tertiary)]">
              {say(`scopes.source.${scopeWords(file)}`, { tool: agent })}
            </p>
          </div>
          {action}
        </div>
      }
    >
      <p data-scope-hook-when className={BODY}>
        {say(`scopes.when.${sentence.key}`, { ...sentence.values, agent })}
      </p>
      <dl className="mt-2 divide-y divide-[color:var(--color-overlay-1)]">
        <Fact label={say('scopes.label.reach')}>
          <p className={cn(BODY, 'font-[var(--font-weight-emphasis)]')}>{say(`scopes.reach.${reach}.who`, { variable: VARIABLE[file.tool] })}</p>
          <p className={cn('mt-1', NOTE)}>{say(reachNoteKey(file, scopes))}</p>
        </Fact>
        {parity ? (
          <Fact label={say('scopes.label.tools')}>
            <ToolEntries lead={hook} parity={parity} scopes={scopes} t={t} />
          </Fact>
        ) : null}
        <Fact label={say('scopes.label.script')}>
          <ScriptFact hook={hook} reportItem={reportItem} scopes={scopes} t={t} />
        </Fact>
        {notes.length > 0 ? (
          <Fact label={say('scopes.label.notes')}>
            <ul className="flex flex-col gap-1.5">
              {notes.map((note) => (
                <li key={note.key} data-scope-tag-hint={note.key} className={NOTE}>
                  {note.text}
                </li>
              ))}
            </ul>
          </Fact>
        ) : null}
      </dl>
      <Disclosure
        summary={say('scopes.raw')}
        summaryTestId="scope-hook-raw"
        className="mt-2 border-t border-[color:var(--color-overlay-1)] pt-3"
      >
        <dl className="divide-y divide-[color:var(--color-overlay-1)] pt-1">
          <Fact label={say('scopes.label.event')}>
            <p className={cn('font-mono text-body text-[color:var(--color-text-primary)]', BREAKABLE)}>{hook.event}</p>
            {matchers.length > 0 ? (
              <ul data-scope-matchers className="mt-1 flex flex-col gap-0.5 font-mono text-label text-[color:var(--color-text-tertiary)]">
                {matchers.map((matcher) => (
                  <li key={matcher} className={BREAKABLE}>
                    <Breakable text={matcher} />
                  </li>
                ))}
              </ul>
            ) : null}
          </Fact>
          <Fact label={say('scopes.label.settingsFile')}>
            <p className={cn('font-mono text-label text-[color:var(--color-text-secondary)]', BREAKABLE)}>
              <Breakable text={settingsPath} />
            </p>
          </Fact>
          <Fact label={say('scopes.label.overlap')}>
            <p className={BODY}>{say(file.tool === 'codex' ? 'scopes.runs.codex' : 'scopes.runs.claude')}</p>
          </Fact>
        </dl>
        <EntryExcerpt path={settingsPath} text={entryExcerpt(entries)} note={say('scopes.excerpt.note')} t={t} />
        {onExplain ? (
          <button
            type="button"
            data-scope-explain-detail={file.id}
            onClick={() => onExplain(file.tool, file.picked ? file.id : file.scope)}
            className="mt-3 inline-flex items-center gap-1.5 rounded-chip text-label text-[color:var(--color-indigo-accent)] hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
          >
            <CircleHelp size={ICON_SIZE.sm} aria-hidden />
            {say('scopes.help', { scope: scopeName(file) })}
          </button>
        ) : null}
      </Disclosure>
    </InspectorLayout>
  );
}
