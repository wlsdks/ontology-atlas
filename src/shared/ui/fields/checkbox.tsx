import { useCallback, type InputHTMLAttributes, type ReactNode, type Ref } from "react";

import { cn } from "@/shared/lib/cn";
import { DrawnCheck } from "@/shared/motion/status-glyphs/DrawnCheck";
import { CONTROL_DISABLED_CLASS, fieldLabel } from "../control-class";

type CheckboxName = { label: ReactNode } | { label?: undefined; "aria-label": string };

export type CheckboxProps = CheckboxName &
  Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className" | "size" | "children"> & {
    ref?: Ref<HTMLInputElement>;
    /**
     * `quiet` for the ticks of a list: a column of filled boxes outshouts the button they feed, so
     * the box fills with an overlay instead of the accent.
     */
    tone?: "full" | "quiet";
    /** Some of what this box stands for is ticked: a dash, whatever `checked` says. */
    indeterminate?: boolean;
    /** Placement and type-step tweaks for the label row only; never spec values. */
    className?: string;
  };

const BOX = {
  full: "border-[color:var(--color-text-quaternary)] bg-[color:var(--color-canvas)] checked:border-[color:var(--color-indigo-brand)] checked:bg-[color:var(--color-indigo-brand)] indeterminate:border-[color:var(--color-indigo-brand)] indeterminate:bg-[color:var(--color-indigo-brand)]",
  quiet:
    "border-[color:var(--color-text-tertiary)] bg-transparent checked:border-[color:var(--color-overlay-3)] checked:bg-[color:var(--color-overlay-3)] indeterminate:border-[color:var(--color-overlay-3)] indeterminate:bg-[color:var(--color-overlay-3)]",
} as const;

const MARK = {
  full: "text-[color:var(--color-text-on-accent)]",
  quiet: "text-[color:var(--color-text-secondary)]",
} as const;

export function Checkbox({ ref, label, tone = "full", indeterminate = false, className, onChange, ...rest }: CheckboxProps) {
  // The dash is a property of the element, not an attribute.
  const setBox = useCallback(
    (box: HTMLInputElement | null) => {
      if (box) box.indeterminate = indeterminate;
      if (typeof ref === "function") return ref(box);
      if (ref) ref.current = box;
    },
    [ref, indeterminate],
  );
  return (
    <label className={fieldLabel({ row: true, className })}>
      <span className="grid size-4 shrink-0 place-items-center">
        <input
          ref={setBox}
          type="checkbox"
          className={`${CONTROL_DISABLED_CLASS} motion-checkbox-box peer col-start-1 row-start-1 m-0 size-4 shrink-0 cursor-[inherit] appearance-none rounded-micro border focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] ${BOX[tone]}`}
          {...rest}
          onChange={(event) => {
            // A press takes the dash off, and nothing is drawn again when it comes to the same answer.
            event.currentTarget.indeterminate = indeterminate;
            onChange?.(event);
          }}
        />
        {indeterminate ? (
          <span aria-hidden data-checkbox-dash="" className={cn("pointer-events-none col-start-1 row-start-1 h-0.5 w-2 rounded-full bg-current", MARK[tone])} />
        ) : (
          <DrawnCheck
            size={12}
            // 2 px at this size, or the mark reads weaker than the box it stands in.
            strokeWidth={4}
            drawn={false}
            className={cn("motion-checkbox-mark pointer-events-none col-start-1 row-start-1", MARK[tone])}
          />
        )}
      </span>
      {label}
    </label>
  );
}
