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
import { caretAfterText } from "@/shared/lib/focus-intent/caret-after-text";
import { useWordsOverFile } from "@/shared/lib/edit-provenance/words-over-file";
import { closeKeepingUnsavedText, useTypedWords, useUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { fieldClass } from '@/shared/ui/control-class';
import { GoneFileChoice } from './gone-file';
import { Textarea } from './input';
import { OutsideChangeChoice } from './outside-change-choice';

interface Props {
  value: string;
  editable: boolean;
  /** `shown` is the document's text the person last saw here. */
  onSave: (next: string, shown: string) => void | Promise<void>;
  /** Keeps view mode at the same block level as the edit field it swaps in. */
  as?: "h1" | "h2" | "h3" | "p" | "span" | "div";
  /** A paragraph: the field grows with its words and opens with the caret after them. */
  multiline?: boolean;
  /** What view mode draws for a value that is not shown raw. */
  view?: ReactNode;
  className?: string;
  placeholder?: string;
  allowEmpty?: boolean;
  ariaLabel?: string;
  dataTestId?: string;
  /** The document left the folder: nothing can be saved, and the words stay to be copied. */
  isGone?: boolean;
  /** Says whether the open field holds words, so its page can stay for them. */
  onHoldsWords?: (holds: boolean) => void;
  /** Opens the field at once, for a press that stands elsewhere; `onClosed` follows when it has saved or let go. */
  startsOpen?: boolean;
  onClosed?: () => void;
}

/**
 * Click to edit in place, commit on Enter or blur, cancel on Escape. Back and a shortcut take the
 * field away without a blur, so leaving saves as a blur does. A failed save is the caller's to
 * report: the throw is swallowed and the field stays open on what was typed. Once the document
 * changed under typed words nothing is saved until the person chooses between the two texts.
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
  isGone = false,
  onHoldsWords,
  startsOpen = false,
  onClosed,
}: Props) {
  const [editing, setEditing] = useState(startsOpen);
  const [saving, setSaving] = useState(false);
  const words = useWordsOverFile({ text: value }, saving);
  const draft = words.values.text;
  const hasClash = editing && words.clashes.length > 0;
  /** Two texts wait for the person's choice, so nothing here saves or lets go on its own. */
  const asks = editing && (hasClash || words.isAside || (isGone && words.isDirty));
  const holds = editing && words.isDirty;
  useTypedWords(holds && !asks);
  useEffect(() => {
    if (!holds) return undefined;
    onHoldsWords?.(true);
    return () => onHoldsWords?.(false);
  }, [holds, onHoldsWords]);
  const releaseUnsaved = useUnsavedText(asks);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!editing) return;
    // A name is retyped; a paragraph is written on, and one keystroke over a selected one replaces it all.
    if (multiline) {
      textareaRef.current?.focus();
      caretAfterText(textareaRef.current);
    } else {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing, multiline]);

  const wasEditing = useRef(startsOpen);
  useEffect(() => {
    if (wasEditing.current && !editing) onClosed?.();
    wasEditing.current = editing;
  }, [editing, onClosed]);

  const enterEdit = () => {
    if (!editable || saving) return;
    words.reset();
    setEditing(true);
  };

  const cancel = () => {
    words.reset();
    setEditing(false);
  };

  const commit = async () => {
    if (saving || isGone) return;
    const next = draft.trim();
    if (words.isAside && next === value) return;
    if (!words.isDirty || next === value) {
      cancel();
      return;
    }
    if (!next && !allowEmpty) {
      cancel();
      return;
    }
    setSaving(true);
    try {
      await onSave(next, value);
      if (words.holdsOnly(words.values)) {
        releaseUnsaved();
        setEditing(false);
      } else words.saved({ text: next });
    } catch {
      // The caller reports the failure; the words stay in the field.
    } finally {
      setSaving(false);
    }
  };

  const leaveRef = useLatestRef(() => {
    if (editing && !asks) void commit();
  });
  useEffect(() => () => leaveRef.current(), [leaveRef]);

  const handleKeyDownEdit = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    // While a syllable is being composed, Escape belongs to the input method.
    if (e.key === "Escape" && !isImeComposing(e)) {
      e.preventDefault();
      if (asks) closeKeepingUnsavedText(cancel);
      else cancel();
      return;
    }
    if (e.key === "Enter" && !(multiline && e.shiftKey) && !isImeComposing(e)) {
      e.preventDefault();
      if (!hasClash) void commit();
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
        words.set({ text: e.target.value }),
      onBlur: () => {
        if (!asks) void commit();
      },
      onKeyDown: handleKeyDownEdit,
      "aria-label": ariaLabel,
      "data-testid": dataTestId,
      className: fieldClass({ multiline: true, size: "sm", className: cn("w-full", className) }),
    };
    const field = multiline ? (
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
    ) : <input ref={inputRef} {...sharedProps} />;
    return (
      <>
        {field}
        {isGone && words.isDirty ? (
          <GoneFileChoice text={words.own.text} onDiscard={cancel} testId="inline-gone" className="mt-2" />
        ) : asks ? (
          <OutsideChangeChoice
            className="mt-2"
            hasClash={hasClash}
            isAside={words.isAside}
            onShowFile={words.showFile}
            onBackToMine={words.backToMine}
            inPlace={{ isSaving: saving, onKeepMine: () => void commit(), onDropMine: cancel }}
          />
        ) : null}
      </>
    );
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
