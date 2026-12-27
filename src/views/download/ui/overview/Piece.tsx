import { useLocale } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { pieceSrc, workPieces, type PieceName } from '../../model/work-pieces';

/** The window width a piece's wide shot starts at, as `gateway.css` lays the page out. */
const WIDE_FROM = { tablet: '48rem', desktop: '64rem' } as const;

/**
 * One piece cut from the app's own window. `narrow` is the same thing shot in a narrower window, so
 * its words stay readable where the wide shot would shrink them. Both keep their place before they load.
 * The lighter of page and picture is drawn: compression leaves the picture's ground a shade off the page's.
 */
export function Piece({
  name,
  narrow,
  wideFrom = 'desktop',
  alt,
  eager = false,
  swaps = false,
  className,
  testId,
}: {
  name: PieceName;
  narrow?: PieceName;
  wideFrom?: keyof typeof WIDE_FROM;
  alt: string;
  eager?: boolean;
  /** Takes another piece's place on a press, so it is decoded in the frame that shows it. */
  swaps?: boolean;
  className?: string;
  testId?: string;
}) {
  const locale = useLocale();
  const { sizes } = workPieces(locale);
  return (
    <picture className={cn('isolate block bg-[color:var(--color-canvas)]', className)}>
      {narrow ? <source media={`(min-width: ${WIDE_FROM[wideFrom]})`} srcSet={pieceSrc(name, locale)} {...sizes[name]} /> : null}
      <img
        src={pieceSrc(narrow ?? name, locale)}
        {...sizes[narrow ?? name]}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding={swaps ? 'sync' : 'async'}
        data-testid={testId}
        className="block h-auto w-full mix-blend-lighten text-body leading-body text-[color:var(--color-text-tertiary)]"
      />
    </picture>
  );
}
