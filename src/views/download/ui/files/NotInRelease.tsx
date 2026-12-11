import { useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { INLINE_LINK_CLASS } from '../release/OtherComputers';

/** A release without a file for this platform still offers the two ways in that need none. */
export function NotInRelease({ tag, platform, className, testId }: { tag: string; platform: string; className: string; testId: string }) {
  const t = useTranslations('download.files');
  return (
    <p data-testid={testId} className={className}>
      {t.rich('notInRelease', {
        tag,
        platform,
        sample: (chunks) => (
          <Link to="/$locale/sample/" className={INLINE_LINK_CLASS}>
            {chunks}
          </Link>
        ),
        guide: (chunks) => (
          <Link to="/$locale/guide/$segment/" params={{ segment: 'connect-agent' }} className={INLINE_LINK_CLASS}>
            {chunks}
          </Link>
        ),
      })}
    </p>
  );
}
