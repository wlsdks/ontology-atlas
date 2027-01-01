import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import type { HarnessScopes, SkipAsking, SkipFileLine, SkipFolderAnswer, SkipRow } from '@/shared/lib/harness-scopes/tauri-harness-scopes';
import { Button, RowButton } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';

import { displayPath } from '../model/scope-hook-groups';
import {
  copyTargetOf,
  effectMessage,
  fileById,
  leftOutIds,
  literalText,
  reasonMessage,
  rowValueMessage,
  scopeName,
  scopeWord,
  skipOptionKey,
  skipRowsInOrder,
  sourceMessage,
  valueMessage,
  type SkipMessage,
} from '../model/skip-asking';
import { Breakable, BREAKABLE } from './Breakable';
import { InspectorLayout } from './harness-panes';
import { Fact, type TranslateFn } from './harness-setup-item';
import { LIST_COLUMNS } from './HarnessItemList';

const QUIET = 'text-label text-[color:var(--color-text-tertiary)]';
const LEAD = 'text-pretty text-body text-[color:var(--color-text-secondary)]';

type Say = (message: SkipMessage) => string;

function useSay(t: TranslateFn): Say {
  const skip = useTranslations('harnessSkipAsking') as unknown as (key: string, values?: Record<string, string | number>) => string;
  const harness = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  return (message) => (message.harness ? harness : skip)(message.key, message.values);
}

function sourceText(row: SkipRow, say: Say): string {
  const source = sourceMessage(row);
  if (source.kind === 'differ') return say({ key: 'homes.differ' });
  if (source.kind === 'agree') return say({ key: 'homes.agree', values: { scope: say(source.word), count: source.count } });
  return say(source.word);
}

function leftOutLines(row: SkipRow, scopes: HarnessScopes, say: Say): string[] {
  return row.leftOut.flatMap((id) => {
    const file = fileById(scopes, id);
    return file ? [say({ key: 'leftOut', values: { file: displayPath(file.path, scopes), reason: say(reasonMessage(file)) } })] : [];
  });
}

/** Once under the lead: how many rows may be incomplete, and which files Atlas could not read. */
function unresolvedLine(group: SkipAsking, scopes: HarnessScopes, say: Say, list: (items: string[]) => string): string | null {
  if (group.unresolved === 0) return null;
  const files = leftOutIds(group).flatMap((id) => {
    const file = fileById(scopes, id);
    return file ? [say({ key: 'fileReason', values: { file: displayPath(file.path, scopes), reason: say(reasonMessage(file)) } })] : [];
  });
  return say({ key: 'unresolved', values: { count: group.unresolved, files: list(files) } });
}

/**
 * Settings that skip asking, at the top of Guardrails: the count, the lead that says Atlas only
 * reads, and one row per named setting with its value and where it comes from. Rows are options in
 * the list pane, so the inspector shows the selected one; nothing here changes a setting.
 */
export function SkipAskingGroup({
  scopes,
  reading,
  headingId,
  selectedKey,
  onSelect,
  t,
}: {
  scopes: HarnessScopes | null;
  /** The first read is still running. */
  reading: boolean;
  headingId: string;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  t: TranslateFn;
}): ReactNode {
  const say = useSay(t);
  const format = useFormatter();
  const group = scopes?.skipAsking ?? null;
  if (!group && !reading) return null;
  const unresolved = group && scopes ? unresolvedLine(group, scopes, say, (items) => format.list(items)) : null;
  return (
    <section aria-labelledby={headingId} data-harness-group="skipAsking" data-testid="harness-skip-asking" className="-mx-2.5 flex flex-col">
      <div data-harness-group-line className="flex items-baseline gap-3 border-b border-[color:var(--color-border-strong)] px-2.5 pb-2">
        <h3 id={headingId} className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
          <span className="min-w-0">{t('groups.skipAsking')}</span>
          {group ? (
            <span data-skip-heading className="tabular-nums text-[color:var(--color-text-tertiary)]">
              {say({ key: 'heading', values: { on: group.on, count: group.count } })}
            </span>
          ) : null}
        </h3>
      </div>
      {group ? (
        <>
          <div className="flex flex-col gap-1 px-2.5 pt-2.5 pb-1.5">
            <p data-skip-lead className={LEAD}>{say({ key: 'lead', values: { count: group.count } })}</p>
            {unresolved ? (
              <p data-skip-unresolved className="text-pretty text-label text-[color:var(--color-text-secondary)]">{unresolved}</p>
            ) : null}
          </div>
          <ul role="listbox" aria-labelledby={headingId} className="flex flex-col">
            {skipRowsInOrder(group).map((row) => {
              const key = skipOptionKey(row);
              const selected = key === selectedKey;
              const first = row.folders[0];
              const value = first && row.agree ? say(rowValueMessage(row, first)) : null;
              const incomplete = row.leftOut.length > 0;
              return (
                <li role="none" key={key} className="border-b border-[color:var(--color-border-soft)]">
                  <RowButton
                    role="option"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    data-option-key={key}
                    data-skip-row={row.key}
                    data-skips={row.skips || undefined}
                    data-skip-left-out={incomplete || undefined}
                    active={selected}
                    hoverSurface="lift"
                    size="md"
                    onClick={() => onSelect(key)}
                    className="flex w-full flex-col items-stretch"
                  >
                    <span className={cn(LIST_COLUMNS, 'w-full')}>
                      <span className="flex min-w-0 items-baseline gap-2">
                        <span className={cn('shrink-0 text-body', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
                          {say({ key: `name.${row.key}` })}
                        </span>
                        {value ? (
                          /* A value that lets a session skip asking reads in body ink; one that asks stays quiet. */
                          <span
                            data-skip-value
                            className={cn(
                              'min-w-0 truncate text-label',
                              row.skips ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]',
                            )}
                            title={value}
                          >
                            {value}
                          </span>
                        ) : null}
                      </span>
                      <span />
                      <span data-skip-source className={cn(QUIET, 'whitespace-nowrap')}>
                        {row.skips ? <span className="text-[color:var(--color-text-primary)]">{`${say({ key: 'skips' })} · `}</span> : null}
                        {incomplete ? say({ key: 'incomplete' }) : sourceText(row, say)}
                      </span>
                    </span>
                  </RowButton>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p data-testid="harness-skip-reading" className={cn(QUIET, 'flex items-center gap-2 px-2.5 pt-3')}>
          <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-[color:var(--color-text-quaternary)] motion-reduce:animate-none" />
          {say({ key: 'reading' })}
        </p>
      )}
    </section>
  );
}

function FolderValue({ row, answer, say }: { row: SkipRow; answer: SkipFolderAnswer; say: Say }) {
  return (
    <span className="text-body text-[color:var(--color-text-primary)]">
      {say(valueMessage(row, answer))}
      <span className="text-[color:var(--color-text-tertiary)]">{` · ${say(scopeWord(answer))}`}</span>
    </span>
  );
}

/** When the file that decides a folder's value last changed: what ties a session's behaviour to an edit. */
function Changed({ fileId, scopes, say }: { fileId: string | undefined; scopes: HarnessScopes; say: Say }) {
  const format = useFormatter();
  const file = fileId ? fileById(scopes, fileId) : null;
  if (file?.modifiedMs == null) return null;
  return (
    <p data-skip-changed className={cn(QUIET, 'tabular-nums')}>
      {`${say({ key: 'label.changed' })} ${format.dateTime(new Date(file.modifiedMs), { dateStyle: 'medium' })}`}
    </p>
  );
}

/** One file's values for the row: as JSON spells them, or the type of a wrong-typed one, and what the host does with a value it does not document. */
function FileValues({ line, say }: { line: SkipFileLine; say: Say }) {
  const set = line.values.filter((value) => value.literal !== null || value.wrongType != null);
  if (set.length === 0) return <span className={QUIET}>{say({ key: 'notSet' })}</span>;
  return (
    <>
      {set.map((value) => (
        <span key={value.field} className="flex flex-col gap-0.5">
          <span className={cn('font-mono text-label text-[color:var(--color-text-primary)]', BREAKABLE)}>
            <Breakable text={`${value.field}: ${value.literal ?? `(${value.wrongType})`}`} />
          </span>
          {value.unknown ? (
            <span data-skip-unknown={value.unknown} className={cn(QUIET, 'text-pretty')}>
              {value.wrongType != null
                ? say({ key: `wrongType.${value.unknown}`, values: { type: value.wrongType } })
                : say({ key: `unknownValue.${value.unknown}`, values: { value: literalText(value.literal ?? '') } })}
            </span>
          ) : null}
        </span>
      ))}
    </>
  );
}

function Extras({ row, answer, say }: { row: SkipRow; answer: SkipFolderAnswer; say: Say }) {
  const skippedBy = answer.bypassWarning?.skippedBy;
  return (
    <>
      {answer.bypassWarning ? (
        <p data-skip-bypass-warning className={QUIET}>
          {skippedBy
            ? say({ key: 'bypassWarning.skipped', values: { scope: say(scopeName(skippedBy.scope)) } })
            : say({ key: 'bypassWarning.shown' })}
        </p>
      ) : null}
      {answer.untrusted ? (
        <p data-skip-assumes-trusted className={QUIET}>
          {say({ key: 'assumesTrusted', values: { value: say({ key: `value.${row.key}.${answer.untrusted}` }) } })}
        </p>
      ) : null}
    </>
  );
}

function CopyPath({ path, t }: { path: string; t: TranslateFn }) {
  const { state, copy } = useCopyFeedback();
  return (
    <Button variant="outline" size="sm" data-testid="harness-copy-path" onClick={() => void copy(path)}>
      {state === 'copied' ? t('loop.copied') : state === 'failed' ? t('loop.copyFailed') : t('loop.copyPath')}
    </Button>
  );
}

/** The selected row in the inspector: what decides it, every file read, the rule, the effect, and what Atlas cannot see. */
export function SkipAskingDetail({
  row,
  scopes,
  headingId,
  t,
}: {
  row: SkipRow;
  scopes: HarnessScopes;
  headingId?: string;
  t: TranslateFn;
}) {
  const say = useSay(t);
  const format = useFormatter();
  const group = scopes.skipAsking;
  const first = row.folders[0];
  if (!group || !first) return null;
  const several = row.folders.length > 1;
  const folderPath = (id: string | null) => {
    const folder = group.folders.find((entry) => entry.id === id);
    return folder ? displayPath(folder.path, scopes) : '';
  };
  /* Several folders that agree on User each have their own file; the folder list names them. */
  const decided =
    row.agree && first.source && !(several && first.source.scope === 'user') ? fileById(scopes, first.source.fileId) : null;
  const copyTarget = copyTargetOf(row, scopes);
  const onlyDefault = group.folders.length === 1 && group.folders[0]?.id === 'claude-user';
  const effects = row.agree ? [first] : row.folders.filter((answer, index, all) => all.findIndex((other) => other.value === answer.value) === index);
  return (
    <InspectorLayout
      data-testid="harness-skip-detail"
      data-skip-detail={row.key}
      head={
        <div data-detail-head className="flex flex-col gap-1">
          <h2 id={headingId} className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {say({ key: `name.${row.key}` })}
          </h2>
          <p className="text-body text-[color:var(--color-text-secondary)]">
            {row.agree ? `${say(valueMessage(row, first))} · ` : ''}
            <span className="text-[color:var(--color-text-tertiary)]">{sourceText(row, say)}</span>
          </p>
        </div>
      }
      foot={copyTarget?.realPath ? <CopyPath path={copyTarget.realPath} t={t} /> : undefined}
    >
      {leftOutLines(row, scopes, say).map((line) => (
        <p key={line} data-skip-left-out className="text-pretty text-body text-[color:var(--color-text-primary)]">
          {line}
        </p>
      ))}
      <dl className="-my-2.5 shrink-0 divide-y divide-[color:var(--color-overlay-1)]">
        <Fact label={say({ key: 'label.setting' })}>
          <ul className="flex flex-col gap-0.5">
            {row.fields.map((field) => (
              <li key={field} className={cn('font-mono text-label text-[color:var(--color-text-primary)]', BREAKABLE)}>
                <Breakable text={field} />
              </li>
            ))}
          </ul>
        </Fact>
        <Fact label={say({ key: 'label.decidedBy' })}>
          <div className="flex flex-col gap-1.5">
            {row.agree ? (
              <>
                <FolderValue row={row} answer={first} say={say} />
                {decided ? (
                  <>
                    <p className={cn('font-mono text-label text-[color:var(--color-text-tertiary)]', BREAKABLE)}>
                      <Breakable text={displayPath(decided.path, scopes)} />
                    </p>
                    <Changed fileId={decided.id} scopes={scopes} say={say} />
                  </>
                ) : null}
                <Extras row={row} answer={first} say={say} />
              </>
            ) : null}
            {several ? (
              <div data-skip-homes className="flex flex-col gap-1.5">
                <p className={QUIET}>{say({ key: 'homes.list', values: { count: row.folders.length } })}</p>
                <ul className="flex flex-col gap-1.5">
                  {row.folders.map((answer) => (
                    <li key={answer.folderId ?? ''} data-skip-home={answer.folderId ?? ''} className="flex flex-col gap-0.5">
                      <span className={cn('font-mono text-label text-[color:var(--color-text-tertiary)]', BREAKABLE)}>
                        <Breakable text={folderPath(answer.folderId)} />
                      </span>
                      {row.agree ? null : (
                        <>
                          <FolderValue row={row} answer={answer} say={say} />
                          <Extras row={row} answer={answer} say={say} />
                        </>
                      )}
                      {decided ? null : <Changed fileId={answer.source?.fileId} scopes={scopes} say={say} />}
                    </li>
                  ))}
                </ul>
                <p className={cn(QUIET, 'text-pretty')}>{say({ key: 'homes.which' })}</p>
              </div>
            ) : null}
          </div>
        </Fact>
        <Fact label={say({ key: 'label.effect' })}>
          <div className="flex flex-col gap-1">
            {effects.map((answer) => (
              <p key={answer.value} className="text-pretty text-body text-[color:var(--color-text-primary)]">
                {say(effectMessage(row, answer))}
              </p>
            ))}
            {row.key === 'mode' ? <p className={cn(QUIET, 'text-pretty')}>{say({ key: 'effect.bypassWarning' })}</p> : null}
          </div>
        </Fact>
        <Fact label={say({ key: 'label.files' })}>
          <div className="flex flex-col gap-2">
            <ul className="flex flex-col gap-2">
              {row.files.map((line) => {
                const file = fileById(scopes, line.fileId);
                if (!file) return null;
                const failed = file.status === 'invalid' || file.status === 'unreadable';
                return (
                  <li key={line.fileId} data-skip-file={line.fileId} className="flex flex-col gap-0.5">
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                      <span className="text-label text-[color:var(--color-text-secondary)]">{say(scopeName(file.scope))}</span>
                      <span className={cn('min-w-0 font-mono text-label text-[color:var(--color-text-tertiary)]', BREAKABLE)}>
                        <Breakable text={displayPath(file.path, scopes)} />
                      </span>
                    </span>
                    {failed ? <span className={QUIET}>{say(reasonMessage(file))}</span> : <FileValues line={line} say={say} />}
                    {line.ignored.map((reason) => (
                      <span key={reason} data-skip-ignored={reason} className={cn(QUIET, 'text-pretty')}>
                        {say({ key: `ignoredHere.${reason}` })}
                      </span>
                    ))}
                  </li>
                );
              })}
            </ul>
            {onlyDefault ? <p data-skip-only-default className={cn(QUIET, 'text-pretty')}>{say({ key: 'homes.onlyDefault' })}</p> : null}
            {group.homesNotRead > 0 ? (
              <p data-skip-capped className={cn(QUIET, 'text-pretty')}>{say({ key: 'homes.capped', values: { count: group.homesNotRead } })}</p>
            ) : null}
          </div>
        </Fact>
        <Fact label={say({ key: 'label.rule' })}>
          <p className="flex flex-wrap items-baseline gap-x-2 text-body text-[color:var(--color-text-primary)]">
            <span>{row.order.map((scope) => say(scopeName(scope))).join(' › ')}</span>
            {/* ↗ prefixes an external destination; a WKWebView has no status bar to show it. */}
            <a
              href={row.docs}
              target="_blank"
              rel="noreferrer"
              title={row.docs}
              className={controlClass({
                shape: 'link',
                hoverInk: 'secondary',
                className: 'text-label text-[color:var(--color-text-quaternary)] underline decoration-dotted underline-offset-2',
              })}
            >
              <span aria-hidden data-external-link-marker>↗</span>
              {t('toolsSource')}
            </a>
          </p>
        </Fact>
        <Fact label={say({ key: 'label.unseen' })}>
          <p className={cn(QUIET, 'text-pretty')}>{say({ key: 'unseen', values: { date: format.dateTime(new Date(`${group.rulesReadOn}T00:00:00`), { dateStyle: 'long' }) } })}</p>
        </Fact>
      </dl>
    </InspectorLayout>
  );
}
