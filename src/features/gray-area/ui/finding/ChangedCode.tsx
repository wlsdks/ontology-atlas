import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { GrayAreaChangedPart } from '@/shared/contract/gray-area';
import type { GrayAreaLines } from '@/shared/lib/project-source/tauri-gray-area';
import { CodeLineText } from '@/shared/ui/authored-text/code-line-text';

import { CODE, NOTE, TEXT_ACT, WELL } from '../panel-parts';

/** As many changed lines as show what happened without filling the panel. */
const SHOWN = 12;

const INK = {
  added: 'bg-[color:var(--color-success-a12)] text-[color:var(--map-panel-text-primary)]',
  removed: 'text-[color:var(--map-panel-text-tertiary)]',
  within: 'text-[color:var(--map-panel-text-tertiary)]',
};

function Line({ kind, text }: { kind: keyof typeof INK; text: string }) {
  return (
    <span className={cn('flex gap-2 px-2 py-1.5', INK[kind])}>
      <span className="w-2 shrink-0 select-none">{kind === 'added' ? '+' : kind === 'removed' ? '-' : ''}</span>
      <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{text ? <CodeLineText line={text} /> : ' '}</span>
    </span>
  );
}

/**
 * Each part without the empty lines at its two ends, which say nothing on screen; what is sent keeps
 * them. A change of empty lines alone stays as it is.
 */
function withoutEmptyEnds(parts: readonly GrayAreaChangedPart[]): readonly GrayAreaChangedPart[] {
  const isSaid = ({ text }: { text: string }) => text.trim() !== '';
  const said = parts.filter((part) => part.lines.some(isSaid));
  return said.length === 0 ? parts : said.map((part) => ({ ...part, lines: part.lines.slice(part.lines.findIndex(isSaid), part.lines.findLastIndex(isSaid) + 1) }));
}

/** The parts as far as their first `count` lines. */
function firstLines(parts: readonly GrayAreaChangedPart[], count: number): GrayAreaChangedPart[] {
  const shown: GrayAreaChangedPart[] = [];
  let left = count;
  for (const part of parts) {
    if (left <= 0) break;
    const lines = part.lines.slice(0, left);
    left -= lines.length;
    shown.push({ ...part, lines });
  }
  return shown;
}

/** The changed lines of one file, each run under the line that opens what it stands in. */
export function ChangedCode({ change }: { change: GrayAreaLines }) {
  const t = useTranslations('grayArea');
  const [whole, setWhole] = useState(false);
  const all = useMemo(() => withoutEmptyEnds(change.parts), [change.parts]);
  const count = all.reduce((sum, part) => sum + part.lines.length, 0);
  const parts = whole ? all : firstLines(all, SHOWN);
  return (
    <div className="space-y-1.5">
      <code data-testid="gray-area-changed-code" className={cn(CODE, WELL, 'block overflow-hidden')}>
        {parts.map((part, index) => (
          <span key={index} className="block">
            {part.within ? <Line kind="within" text={part.within} /> : null}
            {part.lines.map((line, at) => <Line key={at} kind={line.isAdded ? 'added' : 'removed'} text={line.text} />)}
          </span>
        ))}
      </code>
      {count > SHOWN && !whole ? <button type="button" className={TEXT_ACT} onClick={() => setWhole(true)}>{t('moreLines', { count })}</button> : null}
      {change.isCut && (whole || count <= SHOWN) ? <p className={NOTE}>{t('codeCut')}</p> : null}
    </div>
  );
}
