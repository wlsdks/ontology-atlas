import { cn } from "@/shared/lib/cn";
import { controlClass } from "../control-class";

/** One answer of a single-choice question as a bordered row; the site adds its own grid and padding. */
export function radioRowClass(checked: boolean, className?: string): string {
  return controlClass({
    shape: "row",
    className: cn(
      "items-center gap-3 border text-left",
      checked
        ? "border-[color:var(--color-text-quaternary)] bg-[color:var(--color-overlay-2)]"
        : "border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] hover:border-[color:var(--color-border-strong)]",
      className,
    ),
  });
}

/** The ring that marks a row as one of several to choose from, filled on the chosen one. */
export function RadioDot({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-4 flex-none place-items-center rounded-full border",
        checked ? "border-[color:var(--color-text-primary)]" : "border-[color:var(--color-text-quaternary)]",
      )}
    >
      {checked ? <span className="size-2 rounded-full bg-[color:var(--color-text-primary)]" /> : null}
    </span>
  );
}
