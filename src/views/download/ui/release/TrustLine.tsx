import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';

/** What this visitor's file is checked by: Apple's notarization, nothing yet on Windows, the update key on Linux. */
export function TrustLine({
  testId,
  className,
  windowsPrimary,
  linuxPrimary,
  handheld,
}: {
  testId: string;
  className?: string;
  windowsPrimary: boolean;
  linuxPrimary: boolean;
  handheld: boolean;
}) {
  const t = useTranslations('download');
  return (
    <p
      data-testid={testId}
      className={cn('break-keep text-body leading-body text-[color:var(--color-text-tertiary)]', className)}
    >
      {handheld
        ? t('trustLineHandheld')
        : windowsPrimary
          ? t('trustLineWindows')
          : linuxPrimary
            ? t('trustLineLinux')
            : t('trustLine')}
    </p>
  );
}
