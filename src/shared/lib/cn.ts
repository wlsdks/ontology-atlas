import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * Registers our type ramp with tailwind-merge, which otherwise classifies `text-<step>` outside its
 * scale as a colour and drops the size next to `text-[color:...]`. Keep in sync with the `--text-*`
 * ramp in `app/styles/tokens.css` (contract test: `cn.test.ts`).
 */
export const TYPE_RAMP_STEPS = [
  'caption',
  'label',
  'code',
  'terminal',
  'body',
  'body-lg',
  'title',
  // Authored document body: 16px paired with `leading-prose`, the size `--measure-doc-column` is
  // derived at.
  'reading',
  'question',
  'display',
  'hero',
  'hero-lg',
  'hero-xl',
  'site-claim',
  'site-heading',
] as const;

/**
 * tailwind-merge does not recognise a custom `leading-` step, so both classes survive and CSS
 * source order picks the winner. Keep in sync with `--leading-*` in `app/styles/tokens.css`
 * (`cn.test.ts`).
 */
export const LEADING_RAMP_STEPS = [
  'caption',
  'label',
  'code',
  'body',
  'body-lg',
  'title',
  'question',
  'display',
  'hero',
  'hero-lg',
  'hero-xl',
  'site-claim',
  'site-heading',
  'display-tight',
  'prose',
] as const;

/**
 * Same failure as the leading ramp; `control-class.ts` compounds a size radius over a shape's
 * base radius. Keep in sync with `--radius-*` in `app/styles/tokens.css` (`cn.test.ts`).
 */
export const RADIUS_RAMP_STEPS = ['micro', 'chip', 'card', 'panel', 'page', 'sheet'] as const;

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: [...TYPE_RAMP_STEPS] }],
      leading: [{ leading: [...LEADING_RAMP_STEPS] }],
      rounded: [{ rounded: [...RADIUS_RAMP_STEPS] }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
