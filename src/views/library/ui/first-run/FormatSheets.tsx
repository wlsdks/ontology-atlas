import { cn } from "@/shared/lib/cn";

/** The paper on the 20 grid: a 2.5 radius sheet with its corner folded down. */
const PAPER = "M6.25 2.75h5l4 4v9a2.5 2.5 0 0 1-2.5 2.5h-6.5a2.5 2.5 0 0 1-2.5-2.5v-10.5a2.5 2.5 0 0 1 2.5-2.5Z";
const FOLD = "M11.25 2.75v2.5a1.5 1.5 0 0 0 1.5 1.5h2.5";

/** What each format's page carries, drawn in construction lines: running text, a titled document, a table. */
const SHEETS = [
  { format: "PDF", body: "M7.5 9.75h5M7.5 12h5M7.5 14.25h3" },
  { format: "DOCX", body: "M7.5 9.5h3.5M7.5 12h5M7.5 14.25h5" },
  { format: "XLSX", body: "M7.5 9.25h5v5.5h-5ZM7.5 12h5M10 9.25v5.5" },
] as const;

/**
 * Three formats a person most often has, drawn with one pen: a 1.5px paper over 1px construction
 * lines, round caps and joins. While files are over the window each sheet rises and takes the
 * accent, a beat after the last; under reduced motion the global override makes the swap immediate.
 */
export function FormatSheets({ raised, className }: { raised: boolean; className?: string }) {
  return (
    <span aria-hidden data-raised={raised || undefined} className={cn("flex items-end justify-center gap-5", className)}>
      {SHEETS.map((sheet, index) => (
        <span
          key={sheet.format}
          className="flex flex-col items-center gap-1 transition-transform duration-[var(--motion-settle)] ease-[var(--motion-ease)] [transition-delay:calc(var(--motion-stagger)*var(--sheet-step,0))]"
          style={{ transform: `translateY(${raised ? -4 : 0}px)`, ["--sheet-step" as string]: raised ? index : 0 }}
        >
          <svg
            viewBox="0 0 20 20"
            width={40}
            height={40}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={cn(
              "transition-colors duration-[var(--motion-base)] ease-[var(--motion-ease)]",
              raised ? "text-[color:var(--color-indigo-accent)]" : "text-[color:var(--color-text-secondary)]",
            )}
          >
            <path d={sheet.body} stroke="var(--color-text-tertiary)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            <path d={PAPER} stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            <path d={FOLD} stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          </svg>
          <span className="font-mono text-caption text-[color:var(--color-text-tertiary)]">{sheet.format}</span>
        </span>
      ))}
    </span>
  );
}
