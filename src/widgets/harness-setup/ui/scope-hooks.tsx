import type { ReactNode } from 'react';
import { CircleHelp, Info } from 'lucide-react';

import { AGENT_TOOL_LABELS } from '@/entities/agent-files';
import {
  ReachMark,
  ScopePath,
  SCOPE_NAMES,
  SCOPE_REACH,
  scopeHookKey,
  type ScopeFinding,
  type ScopeFindings,
  type ScopeHeading,
  type ScopeHookTag,
} from '@/entities/agent-scopes';
import { cn } from '@/shared/lib/cn';
import type { HarnessScopes, ScopeFile, ScopeHook, ScopeTool } from '@/shared/lib/harness-scopes/tauri-harness-scopes';
import { Disclosure, IconButton, RowButton } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { hookSentence } from '../lib/hook-sentence';
import type { SetupGroupId, SetupItem } from '../model/harness-setup';
import { displayPath, hookTitle, reportItemFor, scopeOptionKey, type ScopeHookGroup } from '../model/scope-hook-groups';
import { excerptWindow, ExcerptFooter } from './HarnessExcerpt';
import { Breakable, BREAKABLE } from './Breakable';
import { DETAIL_HEAD, Fact, ItemStatus, NEUTRAL_BADGE, type TranslateFn } from './harness-setup-item';

/** Asks the page to open "Where settings live" on one tool's scope row. */
export type ExplainScope = (tool: ScopeTool, row: string) => void;

const NOTE = 'text-pretty text-label text-[color:var(--color-text-tertiary)]';
const BODY = 'text-pretty text-body text-[color:var(--color-text-primary)]';

/** Claude Code's own scope name; the list and the detail say it in plain words, the (?) explainer keeps it. */
function scopeName(file: ScopeFile): string {
  return SCOPE_NAMES[file.scope];
}

/** The message key a file's scope is named by in plain words; a picked file is its own. */
function scopeWords(file: ScopeFile): string {
  return file.picked ? 'picked' : file.scope;
}

/**
 * The hook's entry written out from the allow-listed fields Rust returns, in the file's own shape.
 * It is never the file's text: `env`, headers, prompts and unknown keys never reach the page.
 */
function entryExcerpt(hook: ScopeHook): string {
  const handler: Record<string, string | number> = {};
  if (hook.kind !== 'other') handler.type = hook.kind;
  if (hook.command !== null) handler.command = hook.command;
  if (hook.timeoutSeconds !== null) handler.timeout = hook.timeoutSeconds;
  const group = { ...(hook.matcher !== null ? { matcher: hook.matcher } : {}), hooks: [handler] };
  return `${JSON.stringify(hook.event)}: ${JSON.stringify([group], null, 2)}`;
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
    : finding.kind === 'all-off' ? say('scopes.finding.allOff', { file: displayPath(finding.path, scopes) })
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
    <p data-scope-finding={finding.kind} className={cn('flex gap-2 px-2.5', NOTE)}>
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
    return <p data-scope-file-note="invalid" className={cn('pl-5 pt-0.5', NOTE)}>{say('scopes.now.invalid', { file: displayPath(file.path, scopes) })}</p>;
  }
  if (file.status === 'unreadable') {
    const reason = file.failure ?? 'io';
    const reasonKey = `scopes.reason.${reason.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}`;
    return (
      <p data-scope-file-note="unreadable" className={cn('pl-5 pt-0.5', NOTE)}>
        {say('scopes.now.unreadable', { file: displayPath(file.path, scopes), reason: say(reasonKey) })}
      </p>
    );
  }
  const shown = file.hooks.length;
  return (
    <>
      {file.hooksTruncated > 0 ? (
        <p data-scope-file-note="truncated" className={cn('pl-5 pt-0.5', NOTE)}>
          {say('scopes.now.truncated', { shown, total: shown + file.hooksTruncated })}
        </p>
      ) : null}
      {file.unknownEvents > 0 ? (
        <p data-scope-file-note="unknown-events" className={cn('pl-5 pt-0.5', NOTE)}>
          {say('scopes.now.unknownEvents', { count: file.unknownEvents })}
        </p>
      ) : null}
    </>
  );
}

function HookTags({ tags, t }: { tags: readonly ScopeHookTag[]; t: TranslateFn }) {
  const say = t as unknown as (key: string) => string;
  const labels = [
    ...tags.map((tag) =>
      tag.kind === 'work-status' ? ['work-status', say('scopes.tag.workStatus')]
      : ['two-files', say(tag.tool === 'codex' ? 'scopes.tag.twoFilesCodex' : 'scopes.tag.twoFilesClaude')],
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

function ScopeFileHeading({
  heading,
  scopes,
  findings,
  onExplain,
  t,
}: {
  heading: ScopeHeading;
  scopes: HarnessScopes;
  findings: ScopeFindings;
  onExplain?: ExplainScope;
  t: TranslateFn;
}) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const { file } = heading;
  const path = displayPath(file.path, scopes);
  return (
    <div
      data-scope-heading={file.id}
      className="sticky -top-4 z-[1] flex flex-col gap-px border-t border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-2.5 pb-1.5 pt-[7px] shadow-[inset_0_-1px_0_var(--color-overlay-1)] before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-2 before:bg-[color:var(--color-canvas)]"
    >
      <div className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-2">
        <ReachMark reach={SCOPE_REACH[file.scope]} />
        <span className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{say(`scopes.group.${scopeWords(file)}`)}</span>
        <span className="shrink-0 whitespace-nowrap rounded-chip border border-[color:var(--color-border-soft)] px-1.5 text-label text-[color:var(--color-text-tertiary)]">
          {AGENT_TOOL_LABELS[file.tool]}
        </span>
        {onExplain ? (
          <IconButton
            label={say('scopes.help', { scope: scopeName(file) })}
            size="xs"
            data-scope-explain={file.id}
            onClick={() => onExplain(file.tool, file.picked ? file.id : file.scope)}
            className="-ml-1 text-[color:var(--color-text-quaternary)]"
          >
            <CircleHelp size={ICON_SIZE.sm} aria-hidden />
          </IconButton>
        ) : null}
      </div>
      <div className="flex h-4 min-w-0 items-center gap-2 pl-5">
        <ScopePath path={path} className="flex-1 text-label text-[color:var(--color-text-tertiary)]" />
        {heading.hooks.length > 0 ? (
          <span className="shrink-0 text-label tabular-nums text-[color:var(--color-text-secondary)]">{say('sectionTotal', { count: heading.hooks.length })}</span>
        ) : null}
      </div>
      {file.tool === 'codex' ? (
        <p data-scope-file-note="codex-review" className={cn('pl-5 pt-0.5', NOTE)}>
          {file.scope === 'project' ? `${say('scopes.heading.codexTrust')} ` : null}
          {say('scopes.heading.codexReview')}
        </p>
      ) : null}
      <FileNotes file={file} scopes={scopes} t={t} />
      {findingsOfFile(file, findings).map((finding) => (
        <FindingLine key={finding.kind} finding={finding} scopes={scopes} t={t} />
      ))}
    </div>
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
  onSelect: (key: string) => void;
  onExplain?: ExplainScope;
  t: TranslateFn;
}) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const lines = findings.lines.filter(
    (finding) => (finding.kind === 'tool-gap' && categoryId === 'blockingHooks') || finding.kind === 'managed-only',
  );
  return (
    <div data-testid="scope-hook-list" className="flex flex-col gap-2">
      {lines.map((finding) => (
        <FindingLine key={finding.kind} finding={finding} scopes={scopes} t={t} />
      ))}
      <div className="flex flex-col">
        {group.headings.map((heading) => {
          const headingId = `${labelledBy}-${heading.file.id}`;
          return (
            <section key={heading.file.id} aria-labelledby={headingId} data-scope-section={scopeWords(heading.file)} className="flex flex-col pb-1">
              <span id={headingId} className="sr-only">
                {`${say(`scopes.group.${scopeWords(heading.file)}`)} · ${AGENT_TOOL_LABELS[heading.file.tool]} · ${displayPath(heading.file.path, scopes)}`}
              </span>
              <ScopeFileHeading heading={heading} scopes={scopes} findings={findings} onExplain={onExplain} t={t} />
              {heading.hooks.length > 0 ? (
                <ul role="listbox" aria-labelledby={headingId} className="flex flex-col gap-0.5">
                  {heading.hooks.map((hook) => {
                    const key = scopeOptionKey(heading.file, hook);
                    const selected = key === selectedKey;
                    const item = reportItemFor(heading.file, hook, scopes, reportItems);
                    const tags = findings.tags.get(scopeHookKey(heading.file.id, hook)) ?? [];
                    const title = readableScript(displayPath(hookTitle(hook), scopes));
                    const { name, folder } = splitTitle(title);
                    return (
                      <li role="none" key={key}>
                        <RowButton
                          role="option"
                          aria-selected={selected}
                          tabIndex={selected ? 0 : -1}
                          data-option-key={key}
                          data-scope-hook={key}
                          active={selected}
                          hoverSurface="lift"
                          size="md"
                          onClick={() => onSelect(key)}
                          title={title}
                          className="min-h-13 w-full flex-col items-stretch justify-center gap-0.5 py-1.5"
                        >
                          <span className="flex min-w-0 items-baseline gap-2">
                            <span className={cn('min-w-0 flex-1 truncate font-mono text-body', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
                              {name}
                            </span>
                            {/* A script on disk needs no mark; only a missing or unresolved script does. */}
                            {item && item.hookStatus !== 'wired' ? <ItemStatus item={{ ...item, approvalGate: undefined }} oneLine t={t} /> : null}
                            <HookTags tags={tags} t={t} />
                          </span>
                          <span className="flex min-w-0 items-baseline gap-2 font-mono text-label text-[color:var(--color-text-tertiary)]">
                            <span className={cn('min-w-0 flex-1', BREAKABLE)}>
                              {hook.event}
                              {hook.matcher ? (
                                <>
                                  {' '}
                                  <Breakable text={hook.matcher} />
                                </>
                              ) : null}
                            </span>
                            {folder ? <ScopePath path={folder} title={title} className="min-w-0 max-w-[45%] shrink-[2]" /> : null}
                          </span>
                        </RowButton>
                      </li>
                    );
                  })}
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
    </div>
  );
}

/**
 * Pane 3 for one hook from any settings file. Its first sentence says when the hook runs and what
 * its answer does, then who it reaches and whether its script is on disk; the event, the file and
 * the entry as written wait in "Show the settings as written".
 */
export function ScopeHookDetail({
  file,
  hook,
  scopes,
  findings,
  reportItem,
  headingId,
  action,
  onExplain,
  t,
}: {
  file: ScopeFile;
  hook: ScopeHook;
  scopes: HarnessScopes;
  findings: ScopeFindings;
  reportItem: SetupItem | null;
  headingId: string;
  action?: ReactNode;
  onExplain?: ExplainScope;
  t: TranslateFn;
}) {
  const say = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const tags = findings.tags.get(scopeHookKey(file.id, hook)) ?? [];
  const agent = AGENT_TOOL_LABELS[file.tool];
  const sentence = hookSentence(hook.event, hook.matcher);
  const reach = reachKey(file);
  const others = (tag: ScopeHookTag) => (tag.kind === 'two-files' ? tag.otherPaths.map((path) => displayPath(path, scopes)) : []);
  const notes = [
    ...(file.tool === 'codex' ? [{ key: 'approval', text: say('hookApprovalGateHint') }] : []),
    ...tags.map((tag) => ({
      key: tag.kind,
      text:
        tag.kind === 'work-status' ?
          say('scopes.tag.workStatusHint')
        : say(tag.tool === 'codex' ? 'scopes.tag.twoFilesCodexHint' : 'scopes.tag.twoFilesClaudeHint', {
            files: [displayPath(file.path, scopes), ...others(tag)].join(', '),
          }),
    })),
  ];
  const settingsPath = displayPath(file.path, scopes);
  return (
    <div data-testid="scope-hook-detail" data-scope-hook={scopeOptionKey(file, hook)}>
      <div data-detail-head className={cn(DETAIL_HEAD, 'flex items-start gap-3')}>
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
      <p data-scope-hook-when className={cn('mt-3', BODY)}>
        {say(`scopes.when.${sentence.key}`, { ...sentence.values, agent })}
      </p>
      <dl className="mt-2 divide-y divide-[color:var(--color-overlay-1)]">
        <Fact label={say('scopes.label.reach')}>
          <p className={cn(BODY, 'font-[var(--font-weight-emphasis)]')}>{say(`scopes.reach.${reach}.who`, { variable: VARIABLE[file.tool] })}</p>
          <p className={cn('mt-1', NOTE)}>{say(reachNoteKey(file, scopes))}</p>
        </Fact>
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
            <p className={cn('font-mono text-body text-[color:var(--color-text-primary)]', BREAKABLE)}>
              {hook.event}
              {hook.matcher ? (
                <span className="text-[color:var(--color-text-tertiary)]">
                  {' · '}
                  <Breakable text={hook.matcher} />
                </span>
              ) : null}
            </p>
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
        <EntryExcerpt path={settingsPath} text={entryExcerpt(hook)} note={say('scopes.excerpt.note')} t={t} />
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
    </div>
  );
}
