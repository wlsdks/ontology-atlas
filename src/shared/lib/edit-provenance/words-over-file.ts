import { useState } from 'react';

import { useLatestRef } from '@/shared/lib/use-latest-ref';

/** What a form holds beside the document it writes, field by field. */
export interface HeldWords<F extends object> {
  /** The document's text each field was opened on, or was last shown. */
  opened: F;
  values: F;
  /** The person's words, put aside while they read the document's. */
  aside: Partial<F> | null;
  /** The fields asked about already: typing back to the old text answers nothing. */
  asked: readonly (keyof F)[];
}

const keysOf = <F extends object>(fields: F) => Object.keys(fields) as (keyof F)[];
const isSame = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const picked = <F extends object>(from: F, keys: (keyof F)[]) => Object.fromEntries(keys.map((key) => [key, from[key]])) as Partial<F>;

export function heldFrom<F extends object>(file: F): HeldWords<F> {
  return { opened: file, values: file, aside: null, asked: [] };
}

/** The fields the document changed while the person was writing in them; neither text may go unasked. */
export function clashingFields<F extends object>({ opened, values, asked }: HeldWords<F>, file: F): (keyof F)[] {
  return keysOf(file).filter((key) =>
    !isSame(file[key], opened[key]) && !isSame(values[key], file[key]) && (asked.includes(key) || !isSame(values[key], opened[key])));
}

/** `held` after the document became `file`: a field with no words of the person's shows the new text. */
export function followFile<F extends object>(held: HeldWords<F>, file: F): HeldWords<F> {
  const clashing = clashingFields(held, file);
  const moved = keysOf(file).filter((key) => !isSame(file[key], held.opened[key]) && !clashing.includes(key));
  if (moved.length === 0 && isSame(clashing, held.asked)) return held;
  const now = picked(file, moved);
  return { ...held, asked: clashing, opened: { ...held.opened, ...now }, values: { ...held.values, ...now } };
}

export function showFileText<F extends object>(held: HeldWords<F>, file: F): HeldWords<F> {
  const clashing = clashingFields(held, file);
  if (clashing.length === 0) return held;
  const now = picked(file, clashing);
  return {
    opened: { ...held.opened, ...now },
    values: { ...held.values, ...now },
    aside: { ...held.aside, ...picked(held.values, clashing) },
    asked: [],
  };
}

export function backToOwnWords<F extends object>(held: HeldWords<F>): HeldWords<F> {
  return { ...held, values: { ...held.values, ...held.aside }, aside: null };
}

/**
 * The words of a form over a document that can change under it. The comparison is with the text the
 * form was opened on, never with a time or with who wrote last: this session's own earlier save says
 * nothing about what came after it. `isSaving` holds still while the form's own words land.
 *
 * A save is made from the render that shows `file`, so the version it states to the writer is the one
 * compared here; a document newer than that is refused there.
 */
export function useWordsOverFile<F extends object>(file: F, isSaving = false) {
  const [held, setHeld] = useState(() => heldFrom(file));
  const now = isSaving ? held : followFile(held, file);
  if (now !== held) setHeld(now);
  const latest = useLatestRef(now);
  return {
    values: now.values,
    opened: now.opened,
    /** The person's words, those put aside included. */
    own: { ...now.values, ...now.aside } as F,
    clashes: isSaving ? [] : clashingFields(now, file),
    isAside: now.aside !== null,
    isDirty: now.aside !== null || keysOf(now.values).some((key) => !isSame(now.values[key], now.opened[key])),
    set: (typed: Partial<F>) => setHeld((current) => ({ ...current, values: { ...current.values, ...typed } })),
    showFile: () => setHeld((current) => showFileText(current, file)),
    backToMine: () => setHeld(backToOwnWords),
    /** Lets go of the words: the form shows the document again. */
    reset: () => setHeld(heldFrom(file)),
    /** Whether nothing was typed or put aside since `sent` was taken to be saved. */
    holdsOnly: (sent: F) => latest.current.aside === null && isSame(latest.current.values, sent),
    /**
     * The document holds `written` now, in the writer's spelling. Words typed since, or put aside, are in
     * no document yet and stay.
     */
    saved: (written: F) => setHeld((current) => ({ ...current, opened: written })),
  };
}
