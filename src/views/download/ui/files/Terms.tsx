import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { oldestSystem } from '../../lib/release/release-facts';
import { filesFor } from '../../lib/release/release-files';
import type { OwnFileProps } from './OwnFile';
import { useServedForMac } from './served-for-mac';
import { NOTE_CLASS } from './text-class';
import { SENTENCE_LINKS } from './way-in-links';

/** Under a first screen's button, what a person must know before pressing it. */
export function Terms({ id, release, thisComputer }: { id: string } & Pick<OwnFileProps, 'release' | 'thisComputer'>) {
  const t = useTranslations('download.files');
  const [file] = thisComputer ? filesFor(release, thisComputer) : [];
  const guessed = useServedForMac();
  return (
    <p id={id} data-testid={id} className={cn(NOTE_CLASS, 'mx-auto mt-3 max-w-[56rem] [text-wrap:balance]')}>
      {release.published ? t('free') : t.rich('missingEarlier', SENTENCE_LINKS)}
      {file ? <span className={cn('block', guessed)}>{t(`needs.${file.platform}`, { min: oldestSystem(file.platform) })}</span> : null}
    </p>
  );
}
