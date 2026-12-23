import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { GrayAreaChange, GrayAreaChangedPart } from '@/shared/lib/project-source/tauri-gray-area';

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
      <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{text || ' '}</span>
    </span>
  );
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
export function ChangedCode({ change }: { change: GrayAreaChange }) {
  const t = useTranslations('grayArea');
  const [whole, setWhole] = useState(false);
  const count = change.parts.reduce((sum, part) => sum + part.lines.length, 0);
  const parts = whole ? change.parts : firstLines(change.parts, SHOWN);
  return (
    <div className="space-y-1.5">
      <code data-testid="gray-area-changed-code" className={cn(CODE, WELL, 'block overflow-hidden')}>
        {parts.map((part, index) => (
          <span key={index} className="block">
            {part.within ? <Line kind="within" text={part.within} /> : null}
            {part.lines.map((line, at) => <Line key={at} kind={line.added ? 'added' : 'removed'} text={line.text} />)}
          </span>
        ))}
      </code>
      {count > SHOWN && !whole ? <button type="button" className={TEXT_ACT} onClick={() => setWhole(true)}>{t('moreLines', { count })}</button> : null}
      {change.cut && (whole || count <= SHOWN) ? <p className={NOTE}>{t('codeCut')}</p> : null}
    </div>
  );
}
