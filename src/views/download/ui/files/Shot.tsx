import { useLocale } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { DOWNLOAD_SHOTS, downloadShotSrc, type DownloadShot } from '../../model/download-shots';

/** One picture of the app; it keeps its place before it loads. */
export function Shot({ name, alt, eager = false, className }: { name: DownloadShot; alt: string; eager?: boolean; className?: string }) {
  return (
    <img
      src={downloadShotSrc(name, useLocale())}
      {...DOWNLOAD_SHOTS[name]}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : undefined}
      decoding="async"
      data-testid={name}
      className={cn('block h-auto w-full text-body leading-body text-[color:var(--color-text-tertiary)]', className)}
    />
  );
}
