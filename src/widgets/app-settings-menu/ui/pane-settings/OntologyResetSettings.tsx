import { useId, useState } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { resetTime, useOntologyReset, type ClearedConcepts } from '@/features/ontology-reset';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { Button, Dialog } from '@/shared/ui';
import { Chip } from '@/shared/ui/controls/controls';
import { useToast } from '@/shared/ui/toast/toast';
import { DETAIL_TOGGLE_CHIP, SettingsRow } from '../settings-primitives';

/** The clear's toast, so the row's Undo takes it away even after Settings closed and opened again. */
const CLEARED_OFFER = 'concepts-cleared';

/**
 * Clears every concept document into `.ontology-atlas/removed/<stamp>/`, and keeps the last clear's
 * Undo in the row until it is used or the next clear. The dialog renders outside the row, because the
 * row can leave under it and the dialog's exit still has to play.
 */
export function OntologyResetSettings() {
  const t = useTranslations('settings.workspaceReset');
  const tSettings = useTranslations('settings');
  const format = useFormatter();
  const toast = useToast();
  const failureSentence = useFailureSentence();
  const reset = useOntologyReset();
  const { undoable, run } = reset;
  const runSaid = run && t(run.act === 'clear' ? 'clearingCount' : 'undoingCount', { done: run.done, total: run.total });
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const ask = () => {
    setAsked(reset.conceptPaths);
    setFailure(null);
    setOpen(true);
  };
  const close = () => {
    if (!busy) setOpen(false);
  };

  const undo = async (cleared: ClearedConcepts) => {
    const running = reset.undo(cleared);
    if (!running) return;
    setUndoing(true);
    toast.dismiss(CLEARED_OFFER);
    try {
      const { restored, skipped, failed, failure: reason } = await running;
      const left = skipped.length + failed.length;
      // A press that came after the last document was back.
      if (restored.length + left === 0) return;
      if (failed.length > 0) {
        if (restored.length === 0) throw reason;
        toast.show(t('undoneSome', { restored: restored.length, left }), 'warning');
      } else if (skipped.length > 0) {
        toast.show(
          t('undonePartial', { restored: restored.length, skipped: skipped.length }),
          'warning',
        );
      } else {
        toast.show(t('undone', { count: restored.length }), 'success');
      }
    } catch (error) {
      toast.show(failureSentence(error, t('undoFailed')).sentence, 'error');
    } finally {
      setUndoing(false);
    }
  };

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      const cleared = await reset.clear(asked);
      setOpen(false);
      toast.show(t('done', { count: cleared.moved.length }), 'success', {
        label: t('undo'),
        onClick: () => void undo(cleared),
      }, { offer: CLEARED_OFFER });
    } catch (error) {
      setFailure(failureSentence(error, t('failed')).sentence);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {reset.ready && (reset.conceptPaths.length > 0 || undoable || run) ? (
        <SettingsRow
          testId="app-settings-reset"
          settingId="folder-reset"
          label={t('label')}
          caption={
            runSaid ?? (undoable
              ? t('captionUndo', {
                  count: undoable.moved.length,
                  when: format.dateTime(resetTime(undoable.stamp), { dateStyle: 'medium', timeStyle: 'short' }),
                })
              : t('caption'))
          }
          control={
            <>
              {undoable ? (
                <Chip
                  data-testid="app-settings-reset-undo"
                  size="lg"
                  tone="secondary"
                  className={DETAIL_TOGGLE_CHIP}
                  disabled={undoing || run !== null}
                  onClick={() => void undo(undoable)}
                >
                  {t('undo')}
                </Chip>
              ) : null}
              {reset.conceptPaths.length > 0 ? (
                <Chip
                  data-testid="app-settings-reset-open"
                  size="lg"
                  tone="secondary"
                  className={DETAIL_TOGGLE_CHIP}
                  disabled={run !== null}
                  onClick={ask}
                >
                  {t('action')}
                </Chip>
              ) : null}
            </>
          }
        />
      ) : null}
      <Dialog
        open={open}
        onClose={close}
        role="alertdialog"
        labelledBy={titleId}
        testId="app-settings-reset-dialog"
      >
        <h2
          id={titleId}
          className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
        >
          {t('dialogTitle', { count: asked.length })}
        </h2>
        <p className="mt-2 text-label leading-prose text-[color:var(--color-text-secondary)]">
          {t('dialogBody')}
        </p>
        {failure ? (
          <p
            role="alert"
            data-testid="app-settings-reset-failure"
            className="mt-3 text-label leading-prose text-[color:var(--color-status-danger)]"
          >
            {failure}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          {/* A clear under way is taken back by its Undo, not stopped halfway, so nothing here offers to. */}
          {busy ? null : (
            <Button variant="ghost" onClick={close} data-testid="app-settings-reset-cancel">
              {tSettings('projectForm.actions.cancel')}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void confirm()}
            data-testid="app-settings-reset-confirm"
          >
            {busy ? (runSaid ?? t('confirming')) : t('confirm')}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
