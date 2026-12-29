import { useTranslations } from 'use-intl';

import { wholeGb } from '../../model/clean-up-rows';

/** A size without a bar. `undefined` is still being read, and `null` could not be. */
export function SizeText({ bytes }: { bytes: number | null | undefined }) {
  const t = useTranslations('thisComputer.cleanUp');
  const unit = useTranslations('workStatus.resources');
  if (bytes === undefined) return <i aria-hidden data-testid="clean-up-unread" className="block h-5 w-11 flex-none rounded-micro bg-[color:var(--color-overlay-2)]" />;
  const gb = bytes === null ? 0 : wholeGb(bytes);
  if (gb === 0) return <span className="flex-none whitespace-nowrap">{t(bytes === null ? 'unknownSize' : 'small')}</span>;
  return (
    <span className="flex-none whitespace-nowrap">
      <span className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{gb}</span> {unit('gb')}
    </span>
  );
}
