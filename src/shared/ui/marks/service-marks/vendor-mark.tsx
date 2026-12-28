import type { CSSProperties } from 'react';

import { cn } from '@/shared/lib/cn';

/**
 * Only bundled mark paths pass: the value goes inside a CSS `url()`, where a stray quotation
 * mark could inject style.
 */
const BUNDLED_MARK = /^\/acp-icons\/[a-z0-9-]+\.svg$/;

/** `src` is a bundled mark's path, never text from outside. */
export function maskOf(src: string, ink: string): CSSProperties {
  const image = `url("${src}")`;
  return {
    backgroundColor: ink,
    maskImage: image,
    WebkitMaskImage: image,
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
    maskPosition: 'center',
    WebkitMaskPosition: 'center',
    maskSize: 'contain',
    WebkitMaskSize: 'contain',
  };
}

const MAKER_MARK_SIZE = { line: 'size-3.25', control: 'size-4', cell: 'size-5', title: 'size-6', heading: 'size-8', block: 'size-10' } as const;
/** `secondary` is a list's own, `tertiary` one of a list nobody uses yet, `quaternary` an agent that cannot work yet. */
const MAKER_MARK_INK = { primary: 'var(--color-text-primary)', secondary: 'var(--color-text-secondary)', tertiary: 'var(--color-text-tertiary)', quaternary: 'var(--color-text-quaternary)' } as const;

/** The same mark in the page's own ink and without a plate, beside the product's name: a heading, a `cell` of a list, a `line` of its small text, a `control`, a sheet's `title`, or the `block` that leads a page. */
export function MakerMark({ src, size = 'heading', ink = size === 'cell' || size === 'line' || size === 'control' ? 'secondary' : 'primary' }: { src: string | null; size?: keyof typeof MAKER_MARK_SIZE; ink?: keyof typeof MAKER_MARK_INK }) {
  const safe = src && BUNDLED_MARK.test(src) ? src : null;
  return <span aria-hidden data-maker-mark={safe ? 'true' : 'empty'} className={cn('shrink-0', MAKER_MARK_SIZE[size])} style={safe ? maskOf(safe, MAKER_MARK_INK[ink]) : undefined} />;
}

/**
 * One other product's mark. Drawn as
 * a mask because the registry SVGs are `fill="currentColor"`, which renders black
 * through `<img>`; masking also runs nothing from the file. We paint the vendor's brand colour
 * or neutral, on a light plate because most marks are drawn for light backgrounds.
 */
export function VendorMark({ src, ink }: { src: string | null; ink: string | null }) {
  const safe = src && BUNDLED_MARK.test(src) ? src : null;
  return (
    <span
      data-vendor-mark={safe ? 'true' : 'empty'}
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-chip border',
        safe
          ? 'border-[color:var(--color-vendor-plate-edge)] bg-[color:var(--color-vendor-plate)]'
          : // No drawing, no plate: an empty white square draws more attention than the name.
            'border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)]',
      )}
    >
      {safe ? (
        <span
          aria-hidden
          data-vendor-mark-ink={ink ? 'brand' : 'neutral'}
          className="size-5"
          style={maskOf(safe, ink ?? 'var(--color-vendor-mark-ink)')}
        />
      ) : null}
    </span>
  );
}

