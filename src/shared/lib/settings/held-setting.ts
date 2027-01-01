/** What a value kept outside the page is, as last read: `null` before the first answer, `failed` where the read was refused. */
export type HeldRead<T> = { value: T } | 'failed' | null;

export interface HeldSetting<T> {
  read(): HeldRead<T>;
  refresh(): Promise<void>;
  /** Shows `value` at once; the next read says what was kept. */
  show(value: T): void;
  /** What was not kept at the last press, `null` where it was. */
  refused(): string | null;
  /** Says it on every row that shows this, whichever press it was. */
  refuse(what: string | null): void;
  subscribe(onChange: () => void): () => void;
}

/** One value the app keeps outside the page, read for as long as somebody shows it and dropped after. */
export function heldSetting<T>(ask: () => Promise<T>, listen: (onMoved: () => void) => () => void): HeldSetting<T> {
  let held: HeldRead<T> = null;
  let refusal: string | null = null;
  let asked = 0;
  let stop: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  const hold = (next: HeldRead<T>) => {
    held = next;
    tell();
  };
  const refresh = async () => {
    const turn = ++asked;
    const next = await ask().then((value) => ({ value }), () => 'failed' as const);
    if (turn === asked && listeners.size > 0) hold(next);
  };
  return {
    read: () => held,
    refresh,
    show: (value) => hold({ value }),
    refused: () => refusal,
    refuse(what) {
      refusal = what;
      tell();
    },
    subscribe(onChange) {
      listeners.add(onChange);
      if (stop === null) {
        stop = listen(() => void refresh());
        void refresh();
      }
      return () => {
        listeners.delete(onChange);
        if (listeners.size > 0) return;
        stop?.();
        stop = null;
        held = null;
        refusal = null;
      };
    },
  };
}
