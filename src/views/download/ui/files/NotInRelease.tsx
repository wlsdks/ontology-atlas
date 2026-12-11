import { useTranslations } from 'use-intl';
import { wayInLinks } from '../release/OtherComputers';

/** A release without a file for this platform still offers the two ways in that need none. */
export function NotInRelease({ tag, platform, className, testId }: { tag: string; platform: string; className: string; testId: string }) {
  const t = useTranslations('download.files');
  return (
    <p data-testid={testId} className={className}>
      {t.rich('notInRelease', { tag, platform, ...wayInLinks() })}
    </p>
  );
}
