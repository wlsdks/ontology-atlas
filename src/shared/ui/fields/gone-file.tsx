import { useTranslations } from 'use-intl';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { Button } from '@/shared/ui/controls/button';

/**
 * Whether an editor says that the file of its words is gone. A file written anew leaves the folder for
 * a moment, so only one that stays away is called gone. While it is, no save can work: the editor
 * draws `GoneFileNote` under the text and `CopyWords` where Save stands.
 */
export function useSaysGone(isGone: boolean): boolean {
  return useDelayedVisible(isGone);
}

/** Stands with the text for as long as its file is gone: a notice that passes leaves a Save that cannot work. */
export function GoneFileNote({ testId, className }: { testId: string; className?: string }) {
  const t = useTranslations('vaultWidgets.editor.gone');
  return (
    <p role="status" data-testid={testId} className={cn('break-keep text-label leading-label text-[color:var(--color-status-warning)]', className)}>
      {t('cannotSave')}
    </p>
  );
}

/** The words of a form as one text to copy: each field under its label, a field without words left out. */
export function wordsUnderLabels(fields: readonly (readonly [label: string, words: string])[]): string {
  return fields.filter(([, words]) => words.trim() !== '').map(([label, words]) => `${label}\n${words.trim()}`).join('\n\n');
}

/** The one press left for words whose file is gone, where Save stood. */
export function CopyWords({ text, testId, variant = 'primary' }: { text: string; testId?: string; variant?: 'primary' | 'outline' }) {
  const t = useTranslations('vaultWidgets.editor.gone');
  const { state, copy } = useCopyFeedback();
  return (
    <Button type="button" variant={variant} size="sm" aria-live="polite" onClick={() => void copy(text)} data-testid={testId}>
      {t(state === 'copied' ? 'copied' : state === 'failed' ? 'copyFailed' : 'copy')}
    </Button>
  );
}

/** What an editor in place draws under its field once the file is gone: why it cannot save, and the two ways to end. */
export function GoneFileChoice({ text, onDiscard, testId, className }: { text: string; onDiscard: () => void; testId: string; className?: string }) {
  const t = useTranslations('vaultWidgets.editor.gone');
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5', className)}>
      <GoneFileNote testId={testId} className="basis-full" />
      <CopyWords text={text} />
      <Button type="button" variant="ghost" size="sm" onClick={onDiscard}>
        {t('discard')}
      </Button>
    </div>
  );
}
