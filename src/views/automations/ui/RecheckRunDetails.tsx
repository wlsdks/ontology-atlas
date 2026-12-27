import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import {
  type RecheckConcept,
  type RecheckRecord,
  type RoundPassEntry,
  recheckUndonePaths,
} from '@/entities/library-round';
import { topologyReturnAddress } from '@/entities/knowledge-graph';
import { useLocalVaultState } from '@/entities/vault-session';
import type { RecheckUndoOutcome, RoundsRunnerValue } from '@/features/library-rounds';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { toErrorMessage } from '@/shared/lib/failures/error-message';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { isForWantOfName, useGitHoldSentence } from '@/shared/lib/git/use-git-hold-sentence';
import { badgeClass } from '@/shared/ui/badge-class';
import { Button, Chip, CloseButton, Dialog, DialogBody, DialogFooter, RowButton } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { FailureDetails } from '@/shared/ui/status/failure-details';
import { formatRecheckSize } from '../model/recheck-size';
import { automationDate } from './automation-date';
import { NameForRuns } from './NameForRuns';

const WARNING = 'text-[color:var(--color-amber-source-a90)]';

/** One line about a run: `warning` when it asks for action, `raw` the failure's own words for the Details under it. */
interface RecheckLine {
  text: string;
  warning: boolean;
  raw?: string | null;
}

/** The run's own line: what it found, or why it held or failed. */
export function useRecheckLead(): (entry: RoundPassEntry, recheck: RecheckRecord) => RecheckLine {
  const t = useTranslations('automations.recheck');
  const tRun = useTranslations('automations');
  const tPress = useTranslations('changeBriefing.recheck');
  const gitHold = useGitHoldSentence();
  const failureSentence = useFailureSentence();
  return (entry, recheck) => {
    if (recheck.error === 'commit-held') {
      const hold = recheck.hold;
      if (hold?.reason === 'branch') return { text: t('commitHeldBranch', { branch: hold.detail }), warning: true };
      return { text: t('commitHeldGit', { reason: gitHold(hold?.detail) }), warning: true };
    }
    if (recheck.error === 'commit-rewritten') {
      const [rewritten, diskDiffers] = [recheck.rewritten ?? [], recheck.diskDiffers ?? []];
      const lines = [
        rewritten.length > 0 ? t('commitRewritten', { files: rewritten.join(', ') }) : null,
        diskDiffers.length > 0 ? tPress('diskDiffers', { names: diskDiffers.join(', ') }) : null,
      ];
      return { text: lines.filter(Boolean).join(' '), warning: true };
    }
    if (recheck.hold) {
      const detail = recheck.hold.detail;
      if (recheck.hold.reason === 'branch') return { text: t('heldBranch', { branch: detail }), warning: true };
      if (recheck.hold.reason === 'refused') return { text: t('heldRefused'), warning: true, raw: detail };
      return { text: t('heldGit', { reason: gitHold(detail) }), warning: true };
    }
    if (recheck.error === 'reply-unreadable') return { text: t('replyUnreadable'), warning: true };
    if (recheck.error === 'head-moved') return { text: t('headMoved'), warning: true };
    if (recheck.error === 'commit-refused') {
      // Always the screen's own sentence: a catalogue one would leave out where the new text was kept.
      const text = recheck.restored && recheck.copy ? t('commitRefused', { count: recheck.restored, copy: recheck.copy }) : t('commitRefusedUnrestored');
      return { text, warning: true, raw: recheck.detail };
    }
    if (recheck.error === 'interrupted') return { text: t('interrupted', { count: recheck.restored ?? 0 }), warning: true };
    if (entry.note === 'stopped') return { text: t('stopped'), warning: false };
    if (entry.note === 'no-agent') return { text: t('noAgent'), warning: true };
    if (entry.outcome === 'failed' && entry.summary) return { text: failureSentence(entry.summary, tRun('failedError'), 'other-program').sentence, warning: true, raw: entry.summary };
    if (recheck.concepts.length === 0) return { text: t('none'), warning: false };
    const count = (outcome: RecheckConcept['outcome']) => recheck.concepts.filter((concept) => concept.outcome === outcome).length;
    return {
      text: t('summary', { checked: recheck.concepts.length, accurate: count('accurate'), outdated: count('outdated'), left: count('left') }),
      warning: false,
    };
  };
}

/** What the run sent, what waits, and what it passed over. */
export function RecheckRunLines({ recheck }: { recheck: RecheckRecord }) {
  const t = useTranslations('automations.recheck');
  const locale = useLocale();
  const lines = [
    recheck.sentBytes > 0 ? t('sent', { size: formatRecheckSize(recheck.sentBytes, locale) }) : null,
    recheck.waiting > 0 ? t('waiting', { count: recheck.waiting }) : null,
    recheck.skippedUncommitted > 0 ? t('skippedUncommitted', { count: recheck.skippedUncommitted }) : null,
    recheck.ignored > 0 ? t('ignored', { count: recheck.ignored }) : null,
  ].filter((line): line is string => line !== null);
  if (lines.length === 0) return null;
  return <div data-testid="recheck-run-lines" className="mt-2 space-y-1">
    {lines.map((line) => <p key={line} className="break-words text-body text-[color:var(--color-text-tertiary)]">{line}</p>)}
  </div>;
}

type Group = 'accurate' | 'outdated' | 'left' | 'undone';
const GROUPS: readonly Group[] = ['accurate', 'outdated', 'left', 'undone'];

const GROUP_BADGE: Record<Group, string> = {
  accurate: 'border-[color:var(--color-indigo-line-a20)] bg-[color:var(--color-indigo-a06)] text-[color:var(--color-indigo-text-soft)]',
  outdated: 'border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-amber-source-a12)] text-[color:var(--color-amber-source-a90)]',
  left: 'border-[color:var(--color-divider)] text-[color:var(--color-text-secondary)]',
  undone: 'border-[color:var(--color-divider)] text-[color:var(--color-text-tertiary)]',
};

/** **View results** and its dialog: each concept by outcome, its reason, and the two undo presses. */
export function RecheckResults({ entry, recheck, ledger, onUndo }: {
  entry: RoundPassEntry;
  recheck: RecheckRecord;
  ledger: readonly RoundPassEntry[];
  onUndo: RoundsRunnerValue['undoRecheck'];
}) {
  const t = useTranslations('automations.recheck');
  const close = useTranslations('automations');
  const tFailure = useTranslations('agentTalk.trouble');
  const gitHold = useGitHoldSentence();
  const locale = useLocale();
  const vault = useLocalVaultState('manifest');
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string | null>(recheck.concepts[0]?.path ?? null);
  const [pending, setPending] = useState<string | null>(null);
  const [answer, setAnswer] = useState<RecheckLine | null>(null);
  /** The undo Git held back for want of a name, to give again once it has one. */
  const [nameless, setNameless] = useState<Parameters<typeof undo> | null>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  // The row focus returns to once an undo has answered, one object per answer. An undone row moves
  // to the Undone group, a new element; a frame can fire before the commit that moves it and focus
  // the row about to go, so focus moves in the commit itself.
  const [returnFocus, setReturnFocus] = useState<{ path: string } | null>(null);
  useLayoutEffect(() => {
    if (returnFocus) rows.current.get(returnFocus.path)?.focus();
  }, [returnFocus]);
  const undone = recheckUndonePaths(ledger, entry.id);
  const groupOf = (concept: RecheckConcept): Group => (concept.outcome === 'accurate' && undone.has(concept.path) ? 'undone' : concept.outcome);
  const undoable = recheck.commit ? recheck.concepts.filter((concept) => groupOf(concept) === 'accurate') : [];
  const titles = new Map((vault.manifest?.docs ?? []).map((doc) => [doc.slug, doc.title]));
  const titleOf = (concept: RecheckConcept) => titles.get(concept.slug) || concept.slug;
  const selected = recheck.concepts.find((concept) => concept.path === chosen) ?? recheck.concepts[0] ?? null;

  if (recheck.concepts.length === 0) return null;

  const undo = async (paths: readonly string[] | undefined, key: string, returnTo: string | null) => {
    setPending(key);
    setAnswer(null);
    const result = await onUndo(entry.id, paths).catch((error: unknown): RecheckUndoOutcome => ({ outcome: 'refused', undone: [], skipped: [], detail: toErrorMessage(error) }));
    setPending(null);
    setAnswer(undoAnswer(result));
    setNameless(result?.outcome === 'held' && isForWantOfName(result.hold) ? [paths, key, returnTo] : null);
    // The runner has read the new ledger before it answers, so this commits with the row's move.
    setReturnFocus(returnTo ? { path: returnTo } : null);
  };

  const undoAnswer = (result: RecheckUndoOutcome | null): RecheckLine | null => {
    if (!result || result.outcome === 'nothing') return null;
    const skipped = result.skipped.map((path) => t('undo.skipped', { document: path })).join(' ');
    if (result.outcome === 'gone') return { text: t('undo.gone'), warning: true };
    if (result.outcome === 'held') {
      const text = result.hold?.reason === 'branch' ? t('undo.heldBranch', { branch: result.hold.detail }) : t('undo.heldGit', { reason: gitHold(result.hold?.detail) });
      return { text: [text, skipped].filter(Boolean).join(' '), warning: true };
    }
    if (result.outcome === 'refused') return { text: [t('undo.failed'), skipped].filter(Boolean).join(' '), warning: true, raw: result.detail };
    const unrecorded = result.unrecorded ? t('undo.unrecorded') : '';
    return { text: [t('undo.done', { count: result.undone.length }), skipped, unrecorded].filter(Boolean).join(' '), warning: result.skipped.length > 0 || unrecorded !== '' };
  };

  const reasonOf = (concept: RecheckConcept): string | null => {
    if (concept.leftReason === 'no-answer') return t('reason.noAnswer');
    if (concept.leftReason === 'changed-meanwhile') return t('reason.changedMeanwhile');
    if (concept.leftReason === 'refused-path') return t('reason.refusedPath', { path: concept.leftPath ?? '' });
    if (concept.leftReason === 'cut-unread') return t('reason.cutUnread', { path: concept.leftPath ?? '' });
    if (concept.leftReason === 'too-large') return t('reason.tooLarge');
    if (concept.leftReason === 'mark-failed') return t('reason.markFailed');
    return concept.reason ? t('dialog.agentReason', { reason: concept.reason }) : null;
  };

  return <div className="mt-2">
    <Chip size="md" hoverInk="strong" hoverSurface="lift" onClick={() => setOpen(true)} data-testid="recheck-view-results">
      {t('viewResults')}
    </Chip>
    <Dialog open={open} onClose={() => setOpen(false)} labelledBy={titleId} size="lg" testId="recheck-results-dialog"
      className="flex max-h-[calc(100dvh-var(--chrome-inset)*2)] flex-col gap-4 overflow-hidden">
      <div className="flex shrink-0 items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('dialog.title')}</h2>
          <p className="mt-1 break-words text-body text-[color:var(--color-text-tertiary)]">
            {`${entry.roundName ? `${entry.roundName} · ` : ''}${automationDate(locale, entry.endedAt)}`}
          </p>
        </div>
        <CloseButton label={close('close')} onClick={() => setOpen(false)} className="-mr-1 -mt-1 flex-none" />
      </div>
      <DialogBody className="grid min-h-0 gap-5 grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <nav aria-label={t('dialog.listLabel')} className="flex min-w-0 flex-col gap-4">
          {GROUPS.map((group) => {
            const members = recheck.concepts.filter((concept) => groupOf(concept) === group);
            if (members.length === 0) return null;
            return <section key={group} className="flex flex-col gap-1">
              <h3 className="text-label text-[color:var(--color-text-tertiary)]">{t(`dialog.${group}`)} · {members.length}</h3>
              <ul className="flex flex-col gap-0.5">
                {members.map((concept) => <li key={concept.path}>
                  <RowButton ref={(element) => {
                    if (element) rows.current.set(concept.path, element);
                    else rows.current.delete(concept.path);
                  }} active={selected?.path === concept.path} aria-current={selected?.path === concept.path ? 'true' : undefined}
                    tone={selected?.path === concept.path ? 'strong' : 'secondary'} hoverInk="strong" hoverSurface="lift" onClick={() => setChosen(concept.path)} data-testid="recheck-result-concept" data-concept={concept.slug}
                    className="w-full text-left">
                    <span className="min-w-0 truncate">{titleOf(concept)}</span>
                  </RowButton>
                </li>)}
              </ul>
            </section>;
          })}
        </nav>
        {selected ? <section aria-live="polite" data-testid="recheck-result-detail" className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="min-w-0 break-words text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{titleOf(selected)}</h3>
            <span className={badgeClass({ shape: 'micro', className: cn('border', GROUP_BADGE[groupOf(selected)]) })}>{t(`dialog.${groupOf(selected)}`)}</span>
          </div>
          <p className="break-all font-mono text-label text-[color:var(--color-text-tertiary)]">{selected.path}</p>
          <p className="break-words text-body text-[color:var(--color-text-secondary)]">
            {selected.outcome === 'accurate' ? t('dialog.accurateLine', { files: selected.files.join(', ') })
              : selected.outcome === 'outdated' ? t('dialog.outdatedLine', { files: selected.files.join(', ') })
              : t('dialog.leftLine')}
          </p>
          {reasonOf(selected) ? <p className="break-words text-body text-[color:var(--color-text-primary)]">{reasonOf(selected)}</p> : null}
          {selected.passage ? <blockquote className="break-words border-l-2 border-[color:var(--color-amber-source-a35)] pl-3 text-body text-[color:var(--color-text-secondary)]">
            {selected.passage}
          </blockquote> : null}
          {selected.files.length > 0 && selected.outcome !== 'accurate' ? (
            <p className="break-words text-body text-[color:var(--color-text-tertiary)]">{t('dialog.filesSent', { files: selected.files.join(', ') })}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Link {...topologyReturnAddress(selected.slug)} data-testid="recheck-open-concept"
              className={controlClass({ shape: 'link', size: 'lg', tone: 'accent' })}>{t('dialog.openConcept')}</Link>
            {groupOf(selected) === 'accurate' && recheck.commit ? (
              <Button variant="outline" size="sm" disabled={pending !== null} data-testid="recheck-undo-concept"
                onClick={() => void undo([selected.path], selected.path, selected.path)}>
                {pending === selected.path ? t('dialog.undoing') : t('dialog.undoOne')}
              </Button>
            ) : null}
          </div>
        </section> : null}
      </DialogBody>
      {answer || undoable.length > 0 ? <DialogFooter>
        {answer ? <div className="mr-auto min-w-0 space-y-1">
          <p role="status" data-testid="recheck-undo-answer" className={cn('break-words text-body', answer.warning ? WARNING : 'text-[color:var(--color-text-secondary)]')}>{answer.text}</p>
          <FailureDetails label={tFailure('details')} raw={answer.raw} />
        </div> : null}
        {undoable.length > 0 ? (
          <Button variant="outline" disabled={pending !== null} data-testid="recheck-undo-run"
            onClick={() => void undo(undefined, 'run', selected?.path ?? null)}>
            {pending === 'run' ? t('dialog.undoing') : t('dialog.undoAll')}
          </Button>
        ) : null}
      </DialogFooter> : null}
      {nameless ? <NameForRuns onNamed={() => void undo(...nameless)} /> : null}
    </Dialog>
  </div>;
}
