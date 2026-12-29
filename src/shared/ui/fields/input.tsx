import {
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { cn } from "@/shared/lib/cn";
import { fieldClass, fieldLabel, type FieldFrame, type FieldSize } from "../control-class";
import { RowDisclosure } from "../controls/row-disclosure";
import { DateInput } from "./date-input";

/**
 * Behaviour layer of a form field, not styling: a required accessible name, and
 * one `error`/`hint` prop that wires `aria-invalid`, `aria-describedby` (error first)
 * and `role="alert"` through `useId`. The className is `fieldClass(...)` verbatim, asserted by
 * a contract. New text fields use this instead of a raw `<input>` or `<textarea>`.
 */

/** The type requires one of the three; a nameless field does not compile. */
type FieldNameProps =
  | { label: ReactNode; "aria-label"?: string; labelledBy?: never }
  | { label?: undefined; "aria-label": string; labelledBy?: never }
  | { label?: undefined; "aria-label"?: undefined; labelledBy: string };

interface FieldCommonProps {
  size?: FieldSize;
  frame?: FieldFrame;
  hint?: ReactNode;
  error?: ReactNode;
  /** Placement and width only; spec values do not go here. */
  className?: string;
}

function useFieldWiring(idProp: string | undefined, hint: ReactNode, error: ReactNode) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const hintId = hint != null ? `${id}-hint` : undefined;
  const errorId = error != null ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  return { id, hintId, errorId, describedBy };
}

function FieldShell({
  id,
  label,
  labelledBy,
  className,
  hint,
  hintId,
  error,
  errorId,
  children,
}: {
  id: string;
  label?: ReactNode;
  labelledBy?: string;
  className?: string;
  hint?: ReactNode;
  hintId?: string;
  error?: ReactNode;
  errorId?: string;
  children: ReactNode;
}) {
  void labelledBy;
  const [shownError, setShownError] = useState(error);
  if (error != null && error !== shownError) setShownError(error);
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      {label != null ? (
        <label htmlFor={id} className={fieldLabel()}>
          {label}
        </label>
      ) : null}
      <div className="flex flex-col">
        {children}
        <RowDisclosure open={error != null} id={`${id}-error-box`} className="pt-1">
          <p id={errorId} role="alert" className="text-body text-[color:var(--color-status-danger)]">
            {shownError}
          </p>
        </RowDisclosure>
      </div>
      {hint != null ? (
        <p id={hintId} className="text-label leading-label text-[color:var(--color-text-quaternary)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export type InputProps = FieldCommonProps &
  FieldNameProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "size" | "aria-label"> & {
    /** A field of the one form a page is for, such as a commit's subject: its edge stands out. */
    leads?: boolean;
  };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, labelledBy, size, frame, leads, hint, error, className, id: idProp, type, ...rest },
  ref,
) {
  const { id, hintId, errorId, describedBy } = useFieldWiring(idProp, hint, error);
  const wiring = {
    ref,
    id,
    "aria-labelledby": labelledBy,
    "aria-invalid": error != null ? true : undefined,
    "aria-describedby": describedBy,
  };
  return (
    <FieldShell {...{ id, label, labelledBy, className, hint, hintId, error, errorId }}>
      {type === "date" ? (
        <DateInput {...wiring} size={size} frame={frame} {...rest} />
      ) : (
        <input {...wiring} type={type} className={fieldClass({ size, frame, leads })} {...rest} />
      )}
    </FieldShell>
  );
});

export type TextareaProps = FieldCommonProps &
  FieldNameProps &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className" | "aria-label"> & {
    /**
     * Grows with the text from the `rows` floor to `maxRows`, then scrolls; the height is set
     * from `scrollHeight` on every value change.
     */
    autoGrow?: boolean;
    /** As on `Input`; three lines high, its text in line with a leading title over it. */
    leads?: boolean;
    maxRows?: number;
  };

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, labelledBy, size, frame, leads, hint, error, className, id: idProp, autoGrow = false, maxRows, ...rest },
  ref,
) {
  const { id, hintId, errorId, describedBy } = useFieldWiring(idProp, hint, error);
  const innerRef = useRef<HTMLTextAreaElement | null>(null);
  const setRefs = useCallback(
    (node: HTMLTextAreaElement | null) => {
      innerRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  const value = rest.value;
  useLayoutEffect(() => {
    if (!autoGrow) return;
    const element = innerRef.current;
    if (!element) return;
    // The seat keeps its height while the field is measured at one row: a scroller beside it that stands at its end
    // would be clamped up by the browser, and read as moved by the person.
    const seat = element.parentElement;
    if (seat) seat.style.minHeight = `${seat.offsetHeight}px`;
    element.style.height = "auto";
    const style = getComputedStyle(element);
    const line = parseFloat(style.lineHeight) || 20;
    // Without the bottom padding: past the ceiling a field shows its next line through it, cut in half.
    const chrome =
      parseFloat(style.paddingTop) +
      parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    const ceiling = maxRows ? maxRows * line + (Number.isFinite(chrome) ? chrome : 0) : Number.POSITIVE_INFINITY;
    const next = Math.min(element.scrollHeight, ceiling);
    element.style.height = `${next}px`;
    element.style.overflowY = element.scrollHeight > ceiling ? "auto" : "hidden";
    if (seat) seat.style.minHeight = "";
  }, [autoGrow, maxRows, value]);
  return (
    <FieldShell {...{ id, label, labelledBy, className, hint, hintId, error, errorId }}>
      <textarea
        ref={setRefs}
        id={id}
        aria-labelledby={labelledBy}
        aria-invalid={error != null ? true : undefined}
        aria-describedby={describedBy}
        className={fieldClass({ multiline: true, size, frame, leads })}
        {...rest}
      />
    </FieldShell>
  );
});
