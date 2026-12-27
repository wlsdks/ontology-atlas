import type { KeyboardEvent, ReactNode } from "react";
import { useRef } from "react";
import { Minus, Plus } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { CONTROL_DISABLED_CLASS } from "../control-class";
import { ICON_SIZE } from "../tokens/icon-size";

export interface NumberStepperProps {
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
  ariaLabel: string;
  /** The number as it is spoken, with its unit. */
  valueText?: string;
  decreaseLabel: string;
  increaseLabel: string;
  testId?: string;
}

/**
 * A whole number changed one at a time, with a button on either side. The number is the one tab stop and
 * takes Up and Down, Home and End; a press on a button gives it the focus, so a button that reaches its
 * limit never drops it.
 */
export function NumberStepper({ value, min, max, onChange, ariaLabel, valueText, decreaseLabel, increaseLabel, testId }: NumberStepperProps) {
  const number = useRef<HTMLSpanElement>(null);
  const change = (next: number) => {
    const within = Math.min(max, Math.max(min, next));
    if (within !== value) onChange(within);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const next = { ArrowUp: value + 1, ArrowDown: value - 1, Home: min, End: max }[event.key];
    if (next === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    change(next);
  };
  const button = (label: string, next: number, glyph: ReactNode) => (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      disabled={next < min || next > max}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        number.current?.focus({ preventScroll: true });
        change(next);
      }}
      className={cn("grid size-7.5 place-items-center rounded-chip text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)]", CONTROL_DISABLED_CLASS)}
    >
      {glyph}
    </button>
  );
  return (
    <div role="group" aria-label={ariaLabel} data-testid={testId} className="inline-flex h-8 flex-none items-center rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)]">
      {button(decreaseLabel, value - 1, <Minus size={ICON_SIZE.md} aria-hidden />)}
      <span
        ref={number}
        role="spinbutton"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuenow={value}
        aria-valuetext={valueText}
        aria-valuemin={min}
        aria-valuemax={max}
        onKeyDown={onKeyDown}
        className="flex h-7.5 w-8 items-center justify-center rounded-chip text-body tabular-nums text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
      >
        {value}
      </span>
      {button(increaseLabel, value + 1, <Plus size={ICON_SIZE.md} aria-hidden />)}
    </div>
  );
}
