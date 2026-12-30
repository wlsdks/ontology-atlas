import { useEffect } from "react";

import { isApplePlatform } from "@/shared/lib/keyboard/command-key";
import { useLatestRef } from "@/shared/lib/use-latest-ref";

interface Combo {
  key: string;
  meta?: boolean;
  shift?: boolean;
  /** Whether Shift must be up, for a key whose Shift form means something else (⌘Z undo, ⌘⇧Z redo). */
  withoutShift?: boolean;
  /** Whether Option must be down or up; either when absent. */
  alt?: boolean;
  /** Command alone, never Control, which with a letter belongs to the program in a terminal. */
  withoutControl?: boolean;
}

export interface TypingShortcut {
  combo: Combo;
  onFire: () => void;
  disabled?: boolean;
  /**
   * Also fires from a text field, for a key no field uses. A field inside a modal keeps every key,
   * and so does one whose own handler took the press.
   */
  inFields?: boolean;
  /** Fires once however long the key is held, for what a repeat would do again and again. */
  once?: boolean;
}

/**
 * Physical key code for a single Latin letter (`d` to `KeyD`): with a Korean input source
 * `event.key` is a jamo, so letter shortcuts match `event.code`. Punctuation keeps character
 * matching.
 */
function physicalCodeFor(key: string): string | null {
  return /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : null;
}

const KEYBOARD_OWNING_POPUP =
  '[role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [role="combobox"]';

function comboMatches(event: KeyboardEvent, combo: Combo): boolean {
  const expectedCode = physicalCodeFor(combo.key);
  if (expectedCode && event.code === expectedCode) return true;
  return (
    event.key.toLowerCase() === combo.key.toLowerCase() || event.key === combo.key
  );
}

/**
 * Global key shortcuts that skip while focus is in an input, textarea or contenteditable, unless
 * one asks for `inFields`.
 */
export function useTypingShortcuts(shortcuts: TypingShortcut[]) {
  // Call sites pass a fresh array literal every render, so depending on it tore the
  // window listener down and rebuilt it on every frame of a canvas-heavy page. The
  // ref keeps the listener installed once and still reads the current callbacks, from the frame that shows them on.
  const shortcutsRef = useLatestRef(shortcuts);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = (event: KeyboardEvent) => {
      // Mid-composition keystrokes belong to the IME, not to a shortcut: while a
      // syllable is being assembled the same physical key is still being typed, and
      // stealing it would break composition. A command key types nothing, so an `inFields`
      // shortcut still answers it: leaving the field commits the syllable.
      if (event.isComposing && !(event.metaKey || event.ctrlKey)) return;

      const target = event.target as HTMLElement | null;
      // A field held while its text is saved takes no typing, though it can keep the focus.
      const isTyping =
        target &&
        !(target as HTMLInputElement).disabled &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      const fieldKeepsKey = isTyping && (event.defaultPrevented || target.closest('[aria-modal="true"]') !== null);
      // An open listbox or menu owns the keyboard too: its options are focused buttons, not inputs, so
      // typing must not fire letter shortcuts.
      if (!isTyping && target?.closest?.(KEYBOARD_OWNING_POPUP)) return;

      for (const shortcut of shortcutsRef.current) {
        if (shortcut.disabled) continue;
        if ((isTyping || event.isComposing) && (fieldKeepsKey || !shortcut.inFields)) continue;
        const { combo, onFire } = shortcut;
        const metaRequired = combo.meta ?? false;
        const metaDown = event.metaKey || event.ctrlKey;
        if (metaRequired !== metaDown) continue;
        // On a Mac, Control with a letter edits the text of a field.
        if (isTyping && event.ctrlKey && isApplePlatform()) continue;
        if (combo.shift && !event.shiftKey) continue;
        if (combo.withoutShift && event.shiftKey) continue;
        if (combo.alt !== undefined && combo.alt !== event.altKey) continue;
        if (combo.withoutControl && event.ctrlKey) continue;
        if (!comboMatches(event, combo)) continue;
        event.preventDefault();
        if (!shortcut.once || !event.repeat) onFire();
        return;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [shortcutsRef]);
}
