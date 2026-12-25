import { useTranslations } from 'use-intl';

import type { Shows, Withheld } from '@/shared/contract/work-changes';
import { Chip } from '@/shared/ui';

import { FOCUS_CLASS } from '../work-classes';
import type { ShownFile } from './use-file-read';

const WHY_WITHHELD = {
  'login-file': 'maybeSecret',
  'from-secret': 'maybeSecret',
  'unknown-origin': 'maybeSecret',
  'not-a-file': 'binary',
  'unclear-name': 'notShown',
  converted: 'notShown',
  link: 'link',
  filter: 'filter',
} as const satisfies Record<Exclude<Withheld, 'secret-name'>, string>;

const WHY_NO_LINES = { empty: 'empty', 'only-name': 'onlyName', 'only-mode': 'onlyMode', image: 'image', binary: 'binary', 'too-large': 'tooLarge' } as const satisfies Record<Exclude<Shows['kind'], 'rows' | 'withheld' | 'too-many-lines'>, string>;

/** Why no lines stand here, in the place of the lines. */
export function FileSentence({ answer, onAgain }: { answer: ShownFile['answer']; onAgain: () => void }) {
  const t = useTranslations('workStatus.startWork');
  const why = (shows: Exclude<Shows, { kind: 'rows' }>) => {
    if (shows.kind === 'too-many-lines') return t('file.tooManyLines', { count: shows.changed });
    if (shows.kind === 'withheld') return shows.why === 'secret-name' ? t('pane.noText') : t(`file.${WHY_WITHHELD[shows.why]}`);
    return t(`file.${WHY_NO_LINES[shows.kind]}`);
  };
  const said = answer.is === 'opening' ? null : answer.is === 'text' ? (answer.file.shows.kind === 'rows' ? null : why(answer.file.shows)) : t(`file.${answer.is}`);
  return (
    <div role="status" data-testid="work-file-said" className="flex min-h-9 items-start gap-3 px-4.5 pt-1 font-sans text-body leading-body text-[color:var(--color-text-primary)]">
      {said === null ? null : <p>{said}</p>}
      {answer.is === 'failed' ? <Chip size="sm" tone="strong" hoverSurface="lift" data-testid="work-file-again" onClick={onAgain} className={`-mt-0.5 h-6 flex-none border-[color:var(--color-border-strong)] py-0 text-body ${FOCUS_CLASS}`}>{t('again')}</Chip> : null}
    </div>
  );
}
