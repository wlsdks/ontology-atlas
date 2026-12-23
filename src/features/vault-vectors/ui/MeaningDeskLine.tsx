import { useState, type MouseEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { vaultIndexPreference } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';
import { vaultVectorSource } from '@/shared/lib/vault-folder/vault-vectors/vault-vector-source';
import { controlClass } from '@/shared/ui/control-class';
import { progressPercent } from '@/shared/lib/locale-text/progress-format';
import { deskAmount, deskSentence } from '../model/sentence/desk-sentence';
import { deskLine, type DeskLine, type DeskLineAction, type DeskProgress } from '../model/desk-line';
import { useSearchFailure, withSearchFailure } from '../model/search-failure';
import { resume, stop, useVectorStatus } from '../model/vector-store';
import { useVectorRunStage } from '../model/stage/desk-stage-presence';
import { sourceModelName } from '../model/model-choices';
import { meaningOfferSetAside } from '../model/offer-set-aside';
import { MeaningModelDialog } from './MeaningModelDialog';

type DeskPress = Exclude<DeskLineAction, 'openSettings'>;

const TONE_INK: Record<DeskLine['tone'], string> = {
  quiet: 'text-[color:var(--color-text-tertiary)]',
  warning: 'text-[color:var(--color-status-warning)]',
  danger: 'text-[color:var(--color-danger-text)]',
};

const QUIET_LINK = controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong', className: 'flex-none whitespace-nowrap text-body underline decoration-[color:var(--color-border-strong)] underline-offset-4' });

/**
 * The one line under the search field: what a search finds now and, beside it, the press that
 * changes that. While search by meaning is prepared the same line counts it, so nothing moves.
 */
export function MeaningDeskLine({ rootPath, markdownFiles, offers = true }: {
  rootPath: string | null;
  markdownFiles: number;
  /** False where the offer to turn search by meaning on stands elsewhere on the screen: the line then has nothing to add. */
  offers?: boolean;
}) {
  const t = useTranslations('library.questionDesk.meaning');
  const locale = useLocale();
  const indexOn = vaultIndexPreference.use() === 'on';
  const searchFailure = useSearchFailure(rootPath);
  const status = withSearchFailure(useVectorStatus(rootPath), searchFailure);
  const stage = useVectorRunStage(rootPath);
  const source = vaultVectorSource.use(rootPath)?.source ?? null;
  const [dialogOpen, setDialogOpen] = useState(false);
  const isSetAside = meaningOfferSetAside.use() === 'on';
  const line = deskLine({
    status, indexOn, markdownFiles,
    runnerModel: source?.kind === 'runner' ? source.model : null,
  });

  // Converting counts nothing of its own, so the bar keeps the value it last drew.
  const [held, setHeld] = useState<DeskProgress | null>(null);
  const live = line?.progress && line.progress !== 'hold' ? line.progress : null;
  if (live && (held?.measure !== live.measure || held.done !== live.done || held.total !== live.total)) setHeld(live);
  const progress = line?.progress === 'hold' ? held : live;

  if (!line) return <div ref={stage} aria-hidden="true" className="mt-2.5 h-5" data-testid="meaning-desk-line" data-state="pending" />;
  const isOffer = line.message === 'words';
  if (isOffer && !offers) return null;

  const openDialog = (event: MouseEvent<HTMLButtonElement>) => {
    // WebKit does not focus a pressed button, so Escape would have nowhere to return focus.
    event.currentTarget.focus({ preventScroll: true });
    setDialogOpen(true);
  };
  const act = (action: DeskPress, event: MouseEvent<HTMLButtonElement>) => {
    if (rootPath === null) return;
    if (action === 'stop') void stop(rootPath);
    else if (action === 'resume') void resume(rootPath);
    // A download is consented to in the dialog, which states its size and the free room first.
    else openDialog(event);
  };
  // The desk opens no Settings: the sentence names the place.
  const action = rootPath === null || line.action === 'openSettings' || (isOffer && isSetAside) ? null : line.action;
  const press = action ? (
    <button type="button" data-testid={`meaning-desk-${action}`} onClick={(event) => act(action, event)} className={QUIET_LINK}>
      {t(action === 'resume' && line.tone !== 'quiet' ? 'tryAgain' : action)}
    </button>
  ) : null;
  const isRunning = action === 'stop';

  return (
    <div
      ref={stage}
      data-testid="meaning-desk-line"
      data-state={line.message}
      className="mt-2.5 flex min-h-5 min-w-0 items-baseline justify-between gap-x-4 text-body leading-body tabular-nums"
    >
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <span data-testid="meaning-desk-sentence" className={cn('min-w-0 [word-break:keep-all]', TONE_INK[line.tone])}>{deskSentence(t, locale, line)}</span>
        {progress ? <PrepareBar progress={progress} label={t('ringLabel')} /> : null}
        {live ? <span className="flex-none text-[color:var(--color-text-tertiary)]" data-testid="meaning-desk-amount">{deskAmount(t, locale, live)}</span> : null}
        {isRunning ? null : press}
      </div>
      {isRunning ? press : isOffer && action ? (
        <button type="button" data-testid="meaning-desk-later" onClick={() => meaningOfferSetAside.write('on')} className={QUIET_LINK}>{t('later')}</button>
      ) : source !== null ? (
        <button type="button" onClick={openDialog} aria-label={t('modelButtonLabel', { model: sourceModelName(source) })} data-testid="meaning-desk-model" className={QUIET_LINK}>
          {t('modelButton', { model: sourceModelName(source) })}
        </button>
      ) : null}
      {rootPath !== null ? <MeaningModelDialog open={dialogOpen} rootPath={rootPath} onClose={() => setDialogOpen(false)} /> : null}
    </div>
  );
}

/** The true share of the work, in 96 px; it moves only when the number does. */
function PrepareBar({ progress, label }: { progress: DeskProgress; label: string }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={progressPercent(progress.done, progress.total)}
      data-testid="meaning-desk-bar"
      data-measure={progress.measure}
      className="relative h-1 w-24 flex-none self-center overflow-hidden rounded-full bg-[color:var(--color-overlay-3)]"
    >
      <span
        // Keyed by what is counted, so files start from nothing instead of running back from the bytes.
        key={`${progress.measure}:${progress.total}`}
        style={{ transform: `scaleX(${progress.fraction})` }}
        className="motion-work-fill absolute inset-0 rounded-full bg-[color:var(--color-text-secondary)]"
      />
    </span>
  );
}
