import { Fragment } from 'react';

import { cn } from '@/shared/lib/cn';
import { plainFileName } from '@/shared/lib/code-line-pieces';

import { FOCUS_CLASS } from '../work-classes';
import { listedPathOf, markedParts, type SaidPiece } from './said-pieces';

/** The files a task changed, as far as what its agent said can open them. */
export interface NamedFiles {
  /** The changed files, by path. */
  listed: readonly string[];
  openPath: string | null;
  press: (path: string) => void;
  /** How a path is written in short. */
  nameOf: (path: string) => string;
}

/** Each control as its code point, line by line. */
export const plain = (text: string) => text.split('\n').map(plainFileName).join('\n');

/** A name of a file or a concept is told apart by itself, so the stars around one go. */
const betweenNames = (text: string, isAfterName: boolean, isBeforeName: boolean) => {
  const begun = isAfterName ? text.replace(/^\*\*(?!\*)/, '') : text;
  return isBeforeName ? begun.replace(/(?<!\*)\*\*$/, '') : begun;
};

const Marked = ({ text }: { text: string }) => markedParts(text).map((part, index) => {
  if (part.kind === 'strong') return <strong key={index} className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{plain(part.text)}</strong>;
  if (part.kind === 'code') return <code key={index} className="font-terminal text-code [font-variant-ligatures:none]">{plain(part.text)}</code>;
  return <Fragment key={index}>{plain(part.text)}</Fragment>;
});

/** The agent's own words as text, strong and code among them: nothing is a link or a picture, and a control stands as its code point. */
export function SaidText({ pieces, files, titleOf }: { pieces: readonly SaidPiece[]; files: NamedFiles; titleOf: (concept: string) => string }) {
  return pieces.map((piece, index) => {
    if (piece.kind === 'text') return <Fragment key={index}><Marked text={betweenNames(piece.text, index > 0, index < pieces.length - 1)} /></Fragment>;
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
        className={cn('inline rounded-micro text-left font-terminal text-code text-[color:var(--color-text-primary)] underline decoration-[color:var(--color-text-tertiary)] decoration-1 underline-offset-3 transition-colors [font-variant-ligatures:none] wrap-anywhere hover:bg-[color:var(--color-overlay-2)]', isOpen && 'bg-[color:var(--color-overlay-3)]', FOCUS_CLASS)}
      >
        {name}
      </button>
    );
  });
}
