import { cn } from '@/shared/lib/cn';

/** A section's heading and its one-line summary; hierarchy comes from size and weight, not a label above. */
export function SectionIntro({
  title,
  sub,
  quiet = false,
}: {
  title: string;
  sub?: string;
  quiet?: boolean;
}) {
  return (
    <>
      <h2
        className={cn(
          'max-w-[48rem] break-keep [text-wrap:balance] font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]',
          quiet ? 'text-display leading-display' : 'text-hero-lg',
        )}
      >
        {title}
      </h2>
      {sub ? (
        <p className="mt-4 max-w-[40rem] break-keep [text-wrap:pretty] text-title leading-title font-normal text-[color:var(--color-text-secondary)]">
          {sub}
        </p>
      ) : null}
    </>
  );
}
