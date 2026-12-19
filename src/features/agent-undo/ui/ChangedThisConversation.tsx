import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { UndoChangedGroup } from '@/shared/lib/agent-undo';
import { Button, controlClass } from '@/shared/ui';

import { useConversationChanges } from '../model/use-conversation-changes';
import { conceptsMade } from '../model/concepts-made';

const filesOf = (groups: readonly UndoChangedGroup[]) => new Set(groups.flatMap((group) => group.files.map((file) => file.path))).size;

/**
 * Every file the conversation's agent turns changed, grouped by the write that changed them, with
 * Undo per group and for the whole conversation. A group goes back whole: a rename takes its
 * referrers with it. A file the person edited afterwards keeps their edit, and its group says so.
 * The files are already saved, and the panel says so; OK folds it to one line that reopens the
 * list. Folding writes nothing and undo stays offered as long as it would be open.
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
  const { changes, undoing, refused, failure, undo } = useConversationChanges(rootPath, conversationId);
  const groups = changes?.groups ?? [];
  // Folded for the list as it stood: a later write, or a word about undo, opens it again.
  const [foldedAt, setFoldedAt] = useState<string | null>(null);
  // A turn whose last scan failed has changes no group lists yet; Undo all records them first.
  const unrecorded = changes?.unrecorded === true;
  if (groups.length === 0 && !unrecorded) return null;

  const standing = groups.filter((group) => !group.undone);
  const fileCount = filesOf(groups);
  const allUndone = groups.length > 0 && standing.length === 0 && !unrecorded;
  const savedWords = allUndone ? t('allUndone') : standing.length < groups.length ? t('savedCount', { count: filesOf(standing) }) : t('savedInFolder');
  const blocked = turnRunning || undoing !== null;
  const refusedPaths = refused.flatMap((group) => group.edited);
  // What the agent made leads; the file count and the saved state stay beside it.
  const made = conceptsMade(groups);
  const listKey = `${conversationId ?? ''}:${groups.map((group) => group.id).join(',')}`;
  // Said until it is finished, and left to the failure's own words right after a press.
  const unfinished = !blocked && failure === null
    && standing.some((group) => group.undoUnfinished && !group.files.some((file) => file.editedSince));
  const needsWords = unrecorded || unfinished || refusedPaths.length > 0 || failure !== null;
  const folded = foldedAt === listKey && !needsWords;

  if (folded) {
    return (
      <section
        data-testid="agent-undo-changes"
        data-folded="true"
        aria-label={t('heading')}
        className="flex items-center justify-between gap-2 px-1 text-label tracking-label text-[color:var(--color-text-tertiary)]"
      >
        <p data-testid="agent-undo-saved-line" className="min-w-0 truncate">{allUndone ? savedWords : t('savedCount', { count: filesOf(standing) })}</p>
        <button
          type="button"
          data-testid="agent-undo-reopen"
          onClick={() => setFoldedAt(null)}
          className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'shrink-0 tracking-label' })}
        >
          {t('reopen')}
        </button>
      </section>
    );
  }

  return (
    <section
      data-testid="agent-undo-changes"
      aria-label={t('heading')}
      className="flex flex-col gap-2 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-3"
    >
      <header className="flex items-center justify-between gap-2">
        <p className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [word-break:keep-all]">
          {made
            ? t('made', {
                list: (['domains', 'capabilities', 'elements'] as const)
                  .filter((kind) => made[kind] > 0)
                  .map((kind) => t(`madeKind.${kind}`, { count: made[kind] }))
                  .join(' · '),
              })
            : t('heading')}
          <span className="ml-2 text-label tracking-label font-normal text-[color:var(--color-text-tertiary)]">
            {t('fileCount', { count: fileCount })}
          </span>
          <span data-testid="agent-undo-saved" className="ml-2 text-label tracking-label font-normal text-[color:var(--color-text-tertiary)]">
            {savedWords}
          </span>
        </p>
        {/* The panel's primary act, outlined: the conversation's Send keeps the one indigo fill. */}
        <Button
          variant="outline"
          size="sm"
          data-testid="agent-undo-ok"
          disabled={needsWords || undoing !== null}
          onClick={() => setFoldedAt(listKey)}
          className="shrink-0"
        >
          {t('ok')}
        </Button>
      </header>

      {unrecorded ? (
        <p role="status" data-testid="agent-undo-unrecorded" className="rounded-chip border border-[color:var(--color-amber-signal-a60)] bg-[color:var(--color-amber-signal-a16)] px-2 py-1 text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">
          {t('unrecorded')}
        </p>
      ) : null}
      {refusedPaths.length > 0 ? (
        <p role="status" data-testid="agent-undo-refused" className="rounded-chip border border-[color:var(--color-amber-signal-a60)] bg-[color:var(--color-amber-signal-a16)] px-2 py-1 text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">
          {t('refused', { paths: refusedPaths.join(', ') })}
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="rounded-chip border border-[color:var(--color-amber-signal-a60)] bg-[color:var(--color-amber-signal-a16)] px-2 py-1 text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">
          {t(failure.partway ? 'stoppedPartway' : 'failed', { reason: t(failure.reason) })}
        </p>
      ) : null}
      {unfinished ? (
        <p role="status" data-testid="agent-undo-unfinished" className="rounded-chip border border-[color:var(--color-amber-signal-a60)] bg-[color:var(--color-amber-signal-a16)] px-2 py-1 text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">
          {t('unfinished')}
        </p>
      ) : null}

      <ul className="flex max-h-48 list-none flex-col gap-1 overflow-y-auto">
        {groups.map((group) => (
          <ChangedGroupRow
            key={group.id}
            group={group}
            blocked={blocked}
            undoing={undoing === group.id}
            onUndo={() => void undo(group.id)}
          />
        ))}
      </ul>
      <div className="flex justify-end">
        <button
          type="button"
          data-testid="agent-undo-all"
          disabled={blocked || (standing.length === 0 && !unrecorded)}
          onClick={() => void undo(null)}
          className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'tracking-label' })}
        >
          {undoing === 'all' ? t('undoing') : t('undoAll')}
        </button>
      </div>
    </section>
  );
}

function ChangedGroupRow({
  group,
  blocked,
  undoing,
  onUndo,
}: {
  group: UndoChangedGroup;
  blocked: boolean;
  undoing: boolean;
  onUndo: () => void;
}) {
  const t = useTranslations('agentUndo');
  const edited = group.files.some((file) => file.editedSince);
  return (
    <li
      data-testid="agent-undo-group"
      data-undone={group.undone ? 'true' : 'false'}
      className="flex items-start justify-between gap-2 rounded-chip border border-[color:var(--color-border-soft)] px-2 py-1.5"
    >
      <ul className="flex min-w-0 list-none flex-col gap-0.5">
        {group.files.map((file) => (
          <li key={file.path} className="flex min-w-0 items-baseline gap-2 text-label tracking-label">
            <span className="shrink-0 text-[color:var(--color-text-tertiary)]">{t(`change.${file.change}`)}</span>
            <span
              className={`min-w-0 truncate ${group.undone ? 'text-[color:var(--color-text-tertiary)] line-through' : 'text-[color:var(--color-text-secondary)]'}`}
              title={file.path}
            >
              {file.path}
            </span>
            {file.editedSince ? (
              <span className="shrink-0 text-[color:var(--color-text-tertiary)]">{t('editedSince')}</span>
            ) : null}
          </li>
        ))}
      </ul>
      {group.undone ? (
        <span className="shrink-0 text-label tracking-label text-[color:var(--color-text-tertiary)]">{t('undone')}</span>
      ) : (
        <button
          type="button"
          data-testid="agent-undo-group-button"
          disabled={blocked || edited}
          title={edited ? t('keptEdit') : group.files.length > 1 ? t('undoTogether', { count: group.files.length }) : undefined}
          onClick={onUndo}
          className={controlClass({ shape: 'chip', size: 'sm', tone: 'secondary', hoverInk: 'strong', hoverBorder: 'strong', className: 'shrink-0 tracking-label' })}
        >
          {undoing ? t('undoing') : t('undo')}
        </button>
      )}
    </li>
  );
}
