import { cn } from "@/shared/lib/cn";

/**
 * The corner fold that marks a concept to review: a right triangle in the warning ink, the same mark
 * on a tile's or a domain's corner, in a domain's header count and in the legend.
 */
export function ReviewFold({ large = false, className, testId }: { large?: boolean; className?: string; testId?: string }) {
  return (
    <span
      aria-hidden
      data-testid={testId}
      className={cn(
        "inline-block shrink-0 bg-[color:var(--color-status-warning)] [clip-path:polygon(0_0,100%_0,100%_100%)]",
        large ? "size-2.5" : "size-2",
        className,
      )}
    />
  );
}
