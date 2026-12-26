import { Fragment } from 'react';

import { cn } from '@/shared/lib/cn';
import { plainFileName } from '@/shared/lib/code-line-pieces';

import { FOCUS_CLASS } from '../work-classes';
import { listedPathOf, type SaidPiece } from './said-pieces';

/** The files a task changed, as far as what its agent said can open them. */
export interface NamedFiles {
  /** The changed files, by path. */
  listed: readonly string[];
  openPath: string | null;
  press: (path: string) => void;
  /** How a path is written in short. */
  nameOf: (path: string) => string;
}

/** The agent's own words as text alone: nothing in them is a link or a picture, and a control stands as its code point. */
export function SaidText({ pieces, files, titleOf }: { pieces: readonly SaidPiece[]; files: NamedFiles; titleOf: (concept: string) => string }) {
  return pieces.map((piece, index) => {
    if (piece.kind === 'text') return <Fragment key={index}>{piece.text.split('\n').map(plainFileName).join('\n')}</Fragment>;
    if (piece.kind === 'concept') return <bdi key={index}>{plainFileName(titleOf(piece.concept))}</bdi>;
    const listed = listedPathOf(piece.path, files.listed);
    const path = listed ?? piece.path;
    const name = <bdi>{plainFileName(`${files.nameOf(path)}${piece.place}`)}</bdi>;
    if (listed === null) return <span key={index} title={plainFileName(path)} className="font-terminal text-code [font-variant-ligatures:none]">{name}</span>;
    const isOpen = listed === files.openPath;
    return (
      <button
        key={index}
        type="button"
        data-testid="work-came-file"
        aria-pressed={isOpen}
        title={plainFileName(path)}
        onClick={() => files.press(listed)}
        className={cn('inline rounded-micro text-left font-terminal text-code text-[color:var(--color-text-primary)] underline decoration-[color:var(--color-text-quaternary)] decoration-1 underline-offset-3 transition-colors [font-variant-ligatures:none] wrap-anywhere hover:bg-[color:var(--color-overlay-2)]', isOpen && 'bg-[color:var(--color-overlay-3)]', FOCUS_CLASS)}
      >
        {name}
      </button>
    );
  });
}
