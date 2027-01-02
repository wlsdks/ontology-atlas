import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { UndoChangedGroup, UndoConversationChanges, UndoHeldBack } from '@/shared/lib/agent-undo';
import { CloseButton, controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useConversationChanges } from '../model/use-conversation-changes';
import { conceptsMade } from '../model/concepts-made';
import { eachInOnePlace, filesToCheck, type FileToCheck } from '../model/files-to-check';
import { filesOfRequest, othersIn, splitRequests, standingFiles, undoableFiles, type OthersChanges, type RequestFile } from '../model/request-files';
import { useRequestStart } from '../model/request-starts';
import { CannotTellFiles } from './CannotTellFiles';

/** The words for each reason: beside the file, on its request's disabled Undo, and after a refusal. */
const HELD_BACK_WORDS = {
  edited: { file: 'editedSince', button: 'keptEdit', refused: 'refused' },
  // Said only after a press: the list is made without asking the editor.
  unsaved: { file: 'editedSince', button: 'keptEdit', refused: 'refusedUnsaved' },
  laterWrite: { file: 'laterWrite', button: 'keptLaterWrite', refused: 'refusedLaterWrite' },
  letterCase: { file: 'letterCase', button: 'keptLetterCase', refused: 'refusedLetterCase' },
} as const satisfies Record<UndoHeldBack, { file: string; button: string; refused: string }>;
const REASONS = Object.keys(HELD_BACK_WORDS) as UndoHeldBack[];

/**
 * The folded line stands under the last answer, so it says whose the files are unless they are that answer's.
 * `unknown`: Atlas was closed since, and a request that wrote nothing leaves no record to tell it by.
 */
const FOLDED_WORDS = {
  latest: { undone: 'allUndone', standing: 'savedCount' },
  earlier: { undone: 'earlierAllUndone', standing: 'earlier' },
  unknown: { undone: 'conversationAllUndone', standing: 'conversationSavedCount' },
} as const;

/** A notice names this many files and counts the rest. */
const FILES_NAMED = 5;

/** A request that changed more files than this lists them behind the chevron: their rows stand just above. */
const FILES_LISTED = 3;

/**
 * The files the conversation's latest request changed, with one Undo for the request, and the
 * earlier requests' files behind a row of their own. A request goes back write by write, the newest
 * first, past a write whose file was changed since, which it names. The files are already saved:
 * closing the box confirms nothing, and the line it leaves opens it again.
 */
export function ChangedThisConversation({
  rootPath,
  conversationId,
  turnRunning,
}: {
  rootPath: string | null;
  conversationId: string | null;
  /** Undo waits while a turn runs: its writes would be counted as the turn's. */
  turnRunning: boolean;
}) {
  const t = useTranslations('agentUndo');
  const { changes, undoing, refused, outdated, failure, undo, dismiss } = useConversationChanges(rootPath, conversationId);
  const { start, chosen, choose } = useRequestStart(rootPath, conversationId, changes, turnRunning);
  const groups = changes?.groups ?? [];
  // A turn whose last scan failed has changes no group lists yet; Undo all records them first.
  const unrecorded = changes?.unrecorded === true;
  // The app closed during a turn: what no write lists is named, and cannot be undone.
  const cutShort = changes?.cutShort ?? null;
  const cannotTell = changes?.cannotTell ?? [];
  if (groups.length === 0 && !unrecorded && !cutShort && cannotTell.length === 0) return null;

  const { latest, earlier } = splitRequests(groups, start);
  const standing = groups.filter((group) => !group.undone);
  const blocked = turnRunning || undoing !== null;
  // Said until it is finished, and left to the failure's own words right after a press.
  const unfinished = !blocked && failure === null
    && standing.some((group) => group.undoUnfinished && !group.files.some((file) => file.heldBack));
  const needsWords = unrecorded || unfinished || refused.length > 0 || outdated.length > 0 || failure !== null;
  // A new write, or the end of a turn, makes it another list: what the person chose was for the one they saw.
  const list = `${turnRunning ? 'running' : 'idle'}:${[...groups, ...cannotTell].map(({ id }) => id).join(',')}`;
  const isOpen = needsWords || (chosen?.list === list ? chosen.open : !turnRunning && (cutShort !== null || latest.length > 0 || cannotTell.some((file) => !file.undone)));

  if (!isOpen) {
    const isAllUndone = groups.length + cannotTell.length > 0 && standing.length === 0 && cannotTell.every((file) => file.undone);
    const words = FOLDED_WORDS[start === null ? 'unknown' : latest.length === 0 && earlier.length > 0 ? 'earlier' : 'latest'];
    const line = isAllUndone ? t(words.undone)
      : standing.length === 0 ? t('heading')
        : t(words.standing, { count: standingFiles(groups) });
    return (
      <section
        data-testid="agent-undo-changes"
        data-folded="true"
        aria-label={t('heading')}
        className="flex items-center justify-between gap-2 px-1 text-label tracking-label text-[color:var(--color-text-tertiary)]"
      >
        <p data-testid="agent-undo-saved-line" className="min-w-0 truncate">
          {line}
        </p>
        <button
          type="button"
          data-testid="agent-undo-reopen"
          onClick={() => choose(list, true)}
          className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'shrink-0 tracking-label' })}
        >
          {t(isAllUndone ? 'showFiles' : 'reopen')}
        </button>
      </section>
    );
  }

  const refusedFiles = refused.flatMap((group) => group.files);
  // It takes none of the files to check, so beside them it says how many it does take.
  const leavesSome = cannotTell.some((file) => !file.undone);
  const undoable = undoableFiles(groups);
  const undoAll = !unrecorded && (standing.length === 0 || (leavesSome && undoable === 0)) ? null : (
    <div className="flex justify-end">
      <button
        type="button"
        data-testid="agent-undo-all"
        disabled={blocked}
        onClick={() => void undo(null)}
        className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'tracking-label' })}
      >
        {undoing === 'all' ? t('undoing') : leavesSome && !unrecorded ? t('undoCount', { count: undoable }) : t('undoAll')}
      </button>
    </div>
  );
  const { toCheck, isBelow } = eachInOnePlace(groups, filesToCheck(cannotTell));
  const listedOf = (request: readonly UndoChangedGroup[]) => filesOfRequest(request).filter((file) => !isBelow(file));
  return (
    <section
      data-testid="agent-undo-changes"
      aria-label={t('heading')}
      className="flex min-h-0 flex-col rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] px-3 py-2.5"
    >
      <ChangedFiles
        latest={latest}
        isLatestKnown={start !== null}
        earlier={earlier.filter((request) => listedOf(request).length > 0)}
        listedOf={listedOf}
        changedByOthers={changes?.changedByOthers ?? []}
        toCheck={toCheck}
        leavesSome={leavesSome}
        blocked={blocked}
        undoing={undoing}
        onUndo={(ids) => void undo(ids)}
        onClose={unrecorded || unfinished || undoing !== null ? null : () => {
          dismiss();
          choose(list, false);
        }}
        notices={(
          <>
            {cutShort ? (
              <Notice testId="agent-undo-cut-short">
                {t('cutShort')}
                {cutShort.changed.length > 0 ? (
                  <span className="mt-1 block [overflow-wrap:anywhere]">
                    {t('cutShortFiles', {
                      paths: cutShort.changed.slice(0, FILES_NAMED).join(', '),
                      more: Math.max(0, cutShort.changed.length - FILES_NAMED),
                    })}
                  </span>
                ) : null}
              </Notice>
            ) : null}
            {unrecorded ? <Notice testId="agent-undo-unrecorded">{t('unrecorded')}</Notice> : null}
            {REASONS.map((reason) => {
              const paths = [...new Set(refusedFiles.filter((file) => file.reason === reason).map((file) => file.path))];
              if (paths.length === 0) return null;
              return <Notice key={reason} isAnswer testId="agent-undo-refused">{t(HELD_BACK_WORDS[reason].refused, { paths: paths.join(', ') })}</Notice>;
            })}
            {outdated.length > 0 ? <Notice isAnswer testId="agent-undo-outdated">{t('outdated', { count: outdated.length, paths: outdated.slice(0, FILES_NAMED).join(', '), more: Math.max(0, outdated.length - FILES_NAMED) })}</Notice> : null}
            {failure ? <Notice isAnswer urgent>{t(failure.partway ? 'stoppedPartway' : 'failed', { reason: t(failure.reason, { path: failure.path }) })}</Notice> : null}
            {unfinished ? <Notice testId="agent-undo-unfinished">{t('unfinished')}</Notice> : null}
          </>
        )}
        // With no earlier request its row is not there, yet a refused write must not keep the rest from going back.
        undoAll={undoAll}
        offersUndoAll={unrecorded || (earlier.length === 0 && refused.length > 0)}
      />
    </section>
  );
}

function ChangedFiles({ latest, isLatestKnown, earlier, listedOf, changedByOthers, toCheck, leavesSome, blocked, undoing, onUndo, onClose, notices, undoAll, offersUndoAll }: {
  latest: readonly UndoChangedGroup[];
  isLatestKnown: boolean;
  earlier: readonly (readonly UndoChangedGroup[])[];
  changedByOthers: UndoConversationChanges['changedByOthers'];
  /** The files of a request that stand in its own list. */
  listedOf: (request: readonly UndoChangedGroup[]) => RequestFile[];
  toCheck: readonly FileToCheck[];
  leavesSome: boolean;
  blocked: boolean;
  undoing: string | null;
  onUndo: (groups: readonly string[]) => void;
  /** Null while the box says something that is still true and still to do. */
  onClose: (() => void) | null;
  notices: ReactNode;
  undoAll: ReactNode;
  offersUndoAll: boolean;
}) {
  const t = useTranslations('agentUndo');
  const id = useId();
  const [showsFiles, setShowsFiles] = useState(false);
  const [showsEarlier, setShowsEarlier] = useState(false);
  const files = listedOf(latest);
  const earlierCount = listedOf(earlier.toReversed().flat()).length;
  const standing = files.filter((file) => !file.undone).length;
  const undoable = undoableFiles(latest);
  const heldBack = undoable > 0 ? null : (files.find((file) => file.heldBack)?.heldBack ?? null);
  // Some of its files are back and some are not, so no count of saved files is true.
  const isHalfUndone = latest.some((group) => !group.undone && group.undoUnfinished);
  const made = conceptsMade(latest);
  const isLong = files.length > FILES_LISTED;
  const hasLatest = files.length > 0;
  // With no files of its own to head the box, the earlier ones head it and stand open.
  const earlierOpen = !hasLatest || showsEarlier;
  const title = !hasLatest
    ? earlier.length > 0 && isLatestKnown ? t('earlier', { count: earlierCount }) : t('heading')
    : made
      ? t('made', {
          list: (['domains', 'capabilities', 'elements'] as const)
            .filter((kind) => made[kind] > 0)
            .map((kind) => t(`madeKind.${kind}`, { count: made[kind] }))
            .join(' · '),
        })
      : t('thisRequest');
  const heading = (
    <>
      <span className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [word-break:keep-all]">{title}</span>
      {hasLatest && !isHalfUndone ? (
        <span data-testid="agent-undo-saved" className="shrink-0 text-label tracking-label text-[color:var(--color-text-tertiary)]">
          {standing === 0 ? t(leavesSome ? 'undone' : 'allUndone') : t('savedInFolder', { count: standing })}
        </span>
      ) : null}
    </>
  );
  return (
    <>
      <header className="flex min-h-8 shrink-0 items-center gap-2">
        {isLong ? (
          <button
            type="button"
            data-testid="agent-undo-files-toggle"
            aria-expanded={showsFiles}
            aria-controls={`${id}-files`}
            onClick={() => setShowsFiles(!showsFiles)}
            className={controlClass({ shape: 'link', tone: 'default', hoverInk: 'strong', className: 'min-w-0 flex-wrap gap-x-2 text-left' })}
          >
            <Chevron open={showsFiles} />
            {heading}
          </button>
        ) : (
          <p className="flex min-w-0 flex-wrap items-center gap-x-2">{heading}</p>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {standing > 0 ? (
            <button
              type="button"
              data-testid="agent-undo-request-button"
              disabled={blocked || heldBack !== null}
              title={heldBack ? t(HELD_BACK_WORDS[heldBack].button) : undefined}
              onClick={() => onUndo(latest.map((group) => group.id))}
              className={UNDO_CHIP}
            >
              {undoing === latest[0]?.id ? t('undoing') : heldBack ? t('undo') : isHalfUndone ? t('finishUndo') : t('undoCount', { count: undoable })}
            </button>
          ) : null}
          {onClose ? <CloseButton data-testid="agent-undo-fold" label={t('collapse')} onClick={onClose} /> : null}
        </span>
      </header>
      <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
        {notices}
        {hasLatest && (!isLong || showsFiles) ? <FileList id={`${id}-files`} files={files} /> : null}
        <OthersNote {...othersIn(latest, changedByOthers)} />
        {offersUndoAll ? undoAll : null}
        {earlier.length > 0 ? (
          <div className={cn('flex flex-col', hasLatest && 'border-t border-[color:var(--color-divider)] pt-1')}>
            {hasLatest ? (
              <button
                type="button"
                data-testid="agent-undo-earlier-toggle"
                aria-expanded={earlierOpen}
                aria-controls={`${id}-earlier`}
                onClick={() => setShowsEarlier(!showsEarlier)}
                className={controlClass({ shape: 'link', tone: 'default', hoverInk: 'strong', className: 'gap-2 self-start text-left tracking-label' })}
              >
                <Chevron open={earlierOpen} />
                {t('earlier', { count: earlierCount })}
              </button>
            ) : null}
            {earlierOpen ? (
              <div id={`${id}-earlier`} className="flex flex-col gap-2">
                <ul className="flex list-none flex-col gap-3 pt-1">
                  {earlier.map((request) => (
                    <EarlierRequest
                      key={request[0]!.id}
                      groups={request}
                      listed={listedOf(request)}
                      others={othersIn(request, changedByOthers)}
                      blocked={blocked}
                      undoing={undoing === request[0]!.id}
                      onUndo={() => onUndo(request.map((group) => group.id))}
                    />
                  ))}
                </ul>
                {offersUndoAll ? null : undoAll}
              </div>
            ) : null}
          </div>
        ) : null}
        <CannotTellFiles files={toCheck} blocked={blocked} undoing={undoing} heldBackWords={(why) => t(HELD_BACK_WORDS[why].file)} onUndo={onUndo} />
      </div>
    </>
  );
}

const UNDO_CHIP = controlClass({ shape: 'chip', size: 'sm', tone: 'secondary', hoverInk: 'strong', hoverBorder: 'strong', className: 'shrink-0 tracking-label' });

function Chevron({ open }: { open: boolean }) {
  return <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn('shrink-0 text-[color:var(--color-text-tertiary)]', open && 'rotate-90')} />;
}

function FileList({ id, files }: { id?: string; files: readonly RequestFile[] }) {
  const t = useTranslations('agentUndo');
  return (
    <ul id={id} className="flex min-w-0 list-none flex-col gap-0.5">
      {files.map((file) => (
        <li key={file.path} data-testid="agent-undo-file" data-undone={file.undone ? 'true' : 'false'} className="flex min-w-0 items-baseline gap-2 text-label tracking-label">
          <span className="shrink-0 text-[color:var(--color-text-tertiary)]">{t(`change.${file.change}`)}</span>
          <span
            className={cn('min-w-0 truncate', file.undone ? 'text-[color:var(--color-text-tertiary)] line-through' : 'text-[color:var(--color-text-secondary)]')}
            title={file.path}
          >
            {file.path}
          </span>
          {file.heldBack ? (
            <span className="shrink-0 text-[color:var(--color-text-tertiary)]">{t(HELD_BACK_WORDS[file.heldBack].file)}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** What Undo leaves alone, and what it may take along, said before the press. */
function OthersNote({ setApart, mayBeInside }: OthersChanges) {
  const t = useTranslations('agentUndo');
  if (setApart.length === 0 && !mayBeInside) return null;
  return (
    <div data-testid="agent-undo-others" className="flex min-w-0 flex-col gap-0.5 text-label tracking-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere] [word-break:keep-all]">
      {setApart.length > 0 ? (
        <p>{t('othersSetApart', { paths: setApart.slice(0, FILES_NAMED).join(', '), more: Math.max(0, setApart.length - FILES_NAMED) })}</p>
      ) : null}
      {mayBeInside ? <p>{t('othersMayBeInside')}</p> : null}
    </div>
  );
}

function EarlierRequest({ groups, listed, others, blocked, undoing, onUndo }: {
  groups: readonly UndoChangedGroup[];
  listed: readonly RequestFile[];
  others: OthersChanges;
  blocked: boolean;
  undoing: boolean;
  onUndo: () => void;
}) {
  const t = useTranslations('agentUndo');
  const files = filesOfRequest(groups);
  const isUndone = files.every((file) => file.undone);
  const heldBack = files.find((file) => file.heldBack)?.heldBack ?? null;
  const isHalfUndone = groups.some((group) => !group.undone && group.undoUnfinished);
  return (
    <li data-testid="agent-undo-group" data-undone={isUndone ? 'true' : 'false'} className="flex items-start justify-between gap-2">
      <div className="flex min-w-0 flex-col gap-1">
        <FileList files={listed} />
        <OthersNote {...others} />
      </div>
      {isUndone ? (
        <span className="shrink-0 text-label tracking-label text-[color:var(--color-text-tertiary)]">{t('undone')}</span>
      ) : (
        <button
          type="button"
          data-testid="agent-undo-group-button"
          disabled={blocked || heldBack !== null}
          title={heldBack ? t(HELD_BACK_WORDS[heldBack].button) : files.length > 1 ? t('undoTogether', { count: files.length }) : undefined}
          onClick={onUndo}
          className={UNDO_CHIP}
        >
          {undoing ? t('undoing') : t(isHalfUndone && !heldBack ? 'finishUndo' : 'undo')}
        </button>
      )}
    </li>
  );
}

/** One sentence the person should read before the list. `isAnswer`: to a press, which may have been far below it. */
function Notice({ testId, isAnswer = false, urgent = false, children }: { testId?: string; isAnswer?: boolean; urgent?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (isAnswer) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [isAnswer]);
  return (
    <p
      ref={ref}
      role={urgent ? 'alert' : 'status'}
      data-testid={testId}
      className="rounded-chip border border-[color:var(--color-amber-signal-a60)] bg-[color:var(--color-amber-signal-a16)] px-2 py-1 text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]"
    >
      {children}
    </p>
  );
}
