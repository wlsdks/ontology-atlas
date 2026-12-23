import { forwardRef, type InputHTMLAttributes } from "react";

import { cn } from "@/shared/lib/cn";
import { fieldClass, type FieldFrame, type FieldSize } from "../control-class";

/**
 * A date field that looks empty while it is. WebKit draws today's date into an empty one, which
 * reads as an answer already given, so until a day is set the browser's own text is hidden and
 * `placeholder` stands in its place; while the person types in it, that text shows, quieter.
 */
export const DateInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "type"> & { size?: FieldSize; frame?: FieldFrame }
>(function DateInput({ size, frame, placeholder, className, value, ...rest }, ref) {
  const empty = value === "";
  return (
    <span className="relative grid min-w-0">
      <input
        ref={ref}
        type="date"
        value={value}
        data-empty={empty || undefined}
        className={fieldClass({
          size,
          frame,
          className: cn(
            "peer w-full min-w-0",
            empty && "[&::-webkit-datetime-edit]:opacity-0 focus:[&::-webkit-datetime-edit]:opacity-60",
            className,
          ),
        })}
        {...rest}
      />
      {empty && placeholder ? (
        <span
          aria-hidden
          data-testid="date-input-empty"
          className={fieldClass({
            size,
            frame,
            className: "pointer-events-none absolute inset-0 flex items-center truncate border-transparent bg-transparent text-[color:var(--color-text-quaternary)] peer-focus:hidden",
          })}
        >
          {placeholder}
        </span>
      ) : null}
    </span>
  );
});
