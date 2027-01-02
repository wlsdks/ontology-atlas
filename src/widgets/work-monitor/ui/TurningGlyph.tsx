import { useState } from 'react';

import { type RowGlyph, StateGlyph } from './StateGlyph';

const IN = '*:col-start-1 *:row-start-1';
const COMES = 'animate-[panelCrossfadeIn_var(--motion-fast)_var(--motion-ease)_both] motion-reduce:animate-none';
const GOES = 'animate-[overlayFadeOut_var(--motion-fast)_var(--motion-ease)_both] motion-reduce:hidden';

/** The shape of a row that stays while what it says changes: the last one gives way to the next in its place. */
export function TurningGlyph({ glyph, isQuiet }: { glyph: RowGlyph; isQuiet?: boolean }) {
  const [shown, setShown] = useState<{ now: RowGlyph; before: RowGlyph | null }>({ now: glyph, before: null });
  if (shown.now !== glyph) setShown({ now: glyph, before: shown.now });
  const { before } = shown;
  return (
    <span className={`grid size-3.5 ${IN}`}>
      <span key={glyph} className={before === null ? undefined : COMES}><StateGlyph glyph={glyph} isQuiet={isQuiet} /></span>
      {before === null ? null : <span key={`from-${before}-${glyph}`} className={GOES} onAnimationEnd={() => setShown({ now: glyph, before: null })}><StateGlyph glyph={before} isQuiet={isQuiet} isPast /></span>}
    </span>
  );
}
