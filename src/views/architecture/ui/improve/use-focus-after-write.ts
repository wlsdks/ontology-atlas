import { useEffect, useRef, type RefObject } from 'react';

/** The pressed control, the state it was pressed against, and whether it has had focus back. */
type Pressed = { control: HTMLElement; state: unknown; returned: boolean };

/**
 * A write disables the pressed button and then often takes it away with its proposal, and either
 * drops keyboard focus to the page. This hands it back: to the control once it can be pressed
 * again, or, when the next state no longer draws it, to what the page asks now, else to the board's
 * selected row. Focus the person
 * has moved since is left alone.
 */
export function useFocusAfterWrite({ column, state, busy }: { column: RefObject<HTMLElement | null>; state: unknown; busy: boolean }) {
  const pressed = useRef<Pressed | null>(null);
  useEffect(() => {
    const from = pressed.current;
    if (!from || busy) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== from.control) {
      pressed.current = null;
      return;
    }
    if (from.control.isConnected) {
      if (!from.returned) from.control.focus();
      from.returned = true;
      return;
    }
    if (from.state === state) return;
    pressed.current = null;
    const question = column.current?.querySelector<HTMLElement>('[data-asks]');
    const row = column.current?.querySelector<HTMLElement>('[role="option"][tabindex="0"]');
    (question ?? row ?? column.current?.querySelector<HTMLElement>('button'))?.focus();
  });
  return () => {
    const active = document.activeElement;
    pressed.current = active instanceof HTMLElement && active !== document.body ? { control: active, state, returned: false } : null;
  };
}
