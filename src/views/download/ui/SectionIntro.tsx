import { useContext } from 'react';
import { cn } from '@/shared/lib/cn';
import { SectionRankContext } from '../model/section-rank';

/**
 * A section's heading and its one-line summary; hierarchy comes from size and weight, not a label
 * above. Only the section that opens a chapter titles it at `hero-lg` (`SectionRankContext`).
 */
export function SectionIntro({ title, sub }: { title: string; sub?: string }) {
  const quiet = useContext(SectionRankContext) === 'block';
  return (
    <>
      <h2
        className={cn(
          'max-w-[48rem] break-keep [text-wrap:balance] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]',
          quiet
            ? 'text-display leading-display font-[var(--font-weight-strong)]'
            : 'text-hero-lg font-[var(--font-weight-signature)]',
        )}
      >
        {title}
      </h2>
      {sub ? (
        <p className="mt-4 max-w-[var(--measure-prose)] break-keep [text-wrap:pretty] text-title leading-title font-normal text-[color:var(--color-text-secondary)]">
          {sub}
        </p>
      ) : null}
    </>
  );
}
