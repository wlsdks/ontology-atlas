import type { ReactNode, Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isApplePlatform } from '@/shared/lib/keyboard/command-key';

import { FOCUS_CLASS } from '../work-classes';
import type { Panel } from './panels';

const WORDS = { list: ['foldList', 'openList'], result: ['foldResult', 'openResult'] } as const;
const KEYS = { list: '⌘B', result: '⌥⌘B' };
/** A terminal's program has Control+B, so the app's own key has Shift beside it. */
const KEYS_ON_LINUX = { list: 'Ctrl+Shift+B', result: 'Ctrl+Shift+Alt+B' };
const PLATE_X = { list: 4, result: 10.4 };
const LINE_X = { list: 6.8, result: 11.2 };

/** The window with one side of it: a plate while the panel stands there, a line once it is folded. */
function PanelGlyph({ panel, isOpen }: { panel: Panel; isOpen: boolean }) {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 18 18" fill="none" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
      <rect x="2.2" y="3.2" width="13.6" height="11.6" rx="2.4" stroke="currentColor" strokeWidth="1.4" />
      {isOpen
        ? <rect x={PLATE_X[panel]} y="5" width="3.6" height="8" rx=".9" fill="currentColor" />
        : <path d={`M${LINE_X[panel]} 3.4v11.2`} stroke="currentColor" strokeWidth="1.4" />}
    </svg>
  );
}

/** Folds a panel and opens it again. `marks` stand before the glyph and belong to the same press; `said` is what they say. */
export function PanelButton({ panel, isOpen, onPress, marks, said, className, ref }: { panel: Panel; isOpen: boolean; onPress: () => void; marks?: ReactNode; said?: string; className?: string; ref: Ref<HTMLButtonElement> }) {
  const t = useTranslations('workStatus.startWork.panels');
  const word = t(WORDS[panel][isOpen ? 0 : 1]);
  return (
    <button
      ref={ref}
      type="button"
      data-testid={`work-panel-${panel}`}
      aria-expanded={isOpen}
      aria-label={said ? `${word}, ${said}` : word}
      title={`${word} ${(isApplePlatform() ? KEYS : KEYS_ON_LINUX)[panel]}`}
      // A press by pointer leaves the typing where it is, in a terminal most of the time.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
      className={cn('flex h-7 flex-none items-center rounded-chip text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS, className)}
    >
      {marks}
      <span className="grid size-7 place-items-center"><PanelGlyph panel={panel} isOpen={isOpen} /></span>
    </button>
  );
}
