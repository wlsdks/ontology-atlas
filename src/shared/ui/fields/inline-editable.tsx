import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/shared/lib/cn";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { useTypedWords } from "@/shared/lib/navigation/unsaved-text";
import { fieldClass } from '@/shared/ui/control-class';
import { Textarea } from './input';

interface Props {
  value: string;
  editable: boolean;
  onSave: (next: string) => void | Promise<void>;
  /** Keeps view mode at the same block level as the edit field it swaps in. */
  as?: "h1" | "h2" | "h3" | "p" | "span" | "div";
  /** A paragraph: the field grows with its words and opens with the caret at its start. */
  multiline?: boolean;
  /** What view mode draws for a value that is not shown raw. */
  view?: ReactNode;
  className?: string;
  placeholder?: string;
  allowEmpty?: boolean;
  ariaLabel?: string;
  dataTestId?: string;
}

/**
 * Click to edit in place, commit on Enter or blur, cancel on Escape. Back and a shortcut take the
 * field away without a blur, so leaving saves as a blur does. A failed save is the caller's to
 * report: the throw is swallowed and the field stays open on what was typed.
 */
export function InlineEditable({
  value,
  editable,
  onSave,
  as = "span",
  multiline = false,
  view,
  className,
  placeholder = "Click to edit",
  allowEmpty = false,
  ariaLabel,
  dataTestId,
}: Props) {
  const [editing, setEditing] = useState(false);
  // Null until something is typed: an untouched field follows a change from outside instead of writing the old words back.
  const [typed, setDraft] = useState<string | null>(null);
  const [startedFrom, setStartedFrom] = useState(value);
  const draft = typed ?? value;
  const nothingTyped = typed === null || typed === startedFrom;
  const [saving, setSaving] = useState(false);
  useTypedWords(editing && !nothingTyped && draft.trim() !== "" && draft !== value);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!editing) return;
    // A name is retyped; a paragraph is amended, and one keystroke over a selected one replaces it all.
    if (multiline) {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(0, 0);
    } else {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing, multiline]);

  const enterEdit = () => {
    if (!editable || saving) return;
    setDraft(null);
    setEditing(true);
  };

  const type = (next: string) => {
    const from = typed === null ? value : startedFrom;
    setStartedFrom(from);
    setDraft(next === from && next === value ? null : next);
  };

  const cancel = () => {
    setDraft(null);
    setEditing(false);
  };

  const commit = async () => {
    if (saving) return;
    const next = draft.trim();
    if (nothingTyped || next === value) {
      setEditing(false);
      return;
    }
    if (!next && !allowEmpty) {
      cancel();
      return;
    }
    setSaving(true);
    try {
      await onSave(next);
      setEditing(false);
    } catch {
      // The caller reports the failure; the words stay in the field.
    } finally {
      setSaving(false);
    }
  };

  const leaveRef = useLatestRef(() => {
    if (editing) void commit();
  });
  useEffect(() => () => leaveRef.current(), [leaveRef]);

  const handleKeyDownEdit = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    // While a syllable is being composed, Escape belongs to the input method.
    if (e.key === "Escape" && !isImeComposing(e)) {
      e.preventDefault();
      cancel();
      return;
    }
    if (e.key === "Enter" && !(multiline && e.shiftKey) && !isImeComposing(e)) {
      e.preventDefault();
      void commit();
    }
  };

  const handleKeyDownView = (e: KeyboardEvent<HTMLElement>) => {
    if (!editable) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      enterEdit();
    }
  };

  if (!editable) {
    return renderView({
      as,
      content: value ? (view ?? value) : placeholder,
      isEmpty: !value,
      className,
      interactive: false,
      onClick: undefined,
      onKeyDown: undefined,
      ariaLabel,
      dataTestId,
    });
  }

  if (editing) {
    const sharedProps = {
      value: draft,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        type(e.target.value),
      onBlur: () => void commit(),
      onKeyDown: handleKeyDownEdit,
      "aria-label": ariaLabel,
      "data-testid": dataTestId,
      className: fieldClass({ multiline: true, size: "sm", className: cn("w-full", className) }),
    };
    if (multiline) {
      return (
        <Textarea
          ref={textareaRef}
          size="sm"
          rows={3}
          autoGrow
          maxRows={8}
          {...sharedProps}
          aria-label={ariaLabel ?? placeholder}
          placeholder={placeholder}
          className={cn("w-full", className)}
        />
      );
    }
    return <input ref={inputRef} {...sharedProps} />;
  }

  return renderView({
    as,
    content: value ? (view ?? value) : placeholder,
    isEmpty: !value,
    className,
    interactive: true,
    onClick: enterEdit,
    onKeyDown: handleKeyDownView,
    ariaLabel,
    dataTestId,
  });
}

const EDITABLE_VIEW_CLASS =
  "cursor-text rounded-chip transition-colors hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]";

const HEADING_TAGS = new Set<NonNullable<Props["as"]>>(["h1", "h2", "h3"]);

function renderView({
  as,
  content,
  isEmpty,
  className,
  interactive,
  onClick,
  onKeyDown,
  ariaLabel,
  dataTestId,
}: {
  as: NonNullable<Props["as"]>;
  content: ReactNode;
  isEmpty: boolean;
  className?: string;
  interactive: boolean;
  onClick?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void;
  ariaLabel?: string;
  dataTestId?: string;
}) {
  // `ariaLabel` names the field for the edit input only. In view mode the content stays the
  // accessible name, and a button view carries the field name as its description.
  const buttonProps = interactive
    ? {
        role: "button" as const,
        tabIndex: 0,
        onClick,
        onKeyDown,
        ...(ariaLabel ? { "aria-description": ariaLabel } : {}),
      }
    : {};
  const rendered = isEmpty ? (
    <span className="text-[color:var(--color-text-quaternary)]">{content}</span>
  ) : (
    content
  );
  /*
   * A heading keeps its tag and role when editable: the pressable surface is a block inside it,
   * because a button role on the host erased the heading from heading navigation.
   */
  if (interactive && HEADING_TAGS.has(as)) {
    const Heading = as as "h1" | "h2" | "h3";
    return (
      <Heading className={className} data-testid={dataTestId}>
        <span {...buttonProps} className={cn("block", EDITABLE_VIEW_CLASS)}>
          {rendered}
        </span>
      </Heading>
    );
  }
  const commonProps = {
    className: interactive ? cn(EDITABLE_VIEW_CLASS, className) : className,
    "data-testid": dataTestId,
    ...buttonProps,
  };
  switch (as) {
    case "h1":
      return <h1 {...commonProps}>{rendered}</h1>;
    case "h2":
      return <h2 {...commonProps}>{rendered}</h2>;
    case "h3":
      return <h3 {...commonProps}>{rendered}</h3>;
    case "p":
      return <p {...commonProps}>{rendered}</p>;
    case "div":
      return <div {...commonProps}>{rendered}</div>;
    case "span":
    default:
      return <span {...commonProps}>{rendered}</span>;
  }
}
