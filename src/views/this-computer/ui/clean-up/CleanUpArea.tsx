import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { HeaderState } from '../../model/clean-up-header';
import { AreaBody, AreaHead } from '../frame/AreaParts';
import { HeadPresses, type HeadActions } from './HeadPresses';
import type { HeadWords } from './use-head-words';

/** What the press does, what goes on, and the one press of the page. */
export function CleanUpArea({ fade, state, words, actions, children }: { fade: string; state: HeaderState; words: HeadWords | null; actions: HeadActions; children: ReactNode }) {
  const t = useTranslations('thisComputer.cleanUp');
  const head = useRef<HTMLDivElement>(null);
  const wasPressed = useRef(false);
  // The pressed button leaves with its state: the keyboard goes on from the next one, unless the person moved on.
  useLayoutEffect(() => {
    if (!wasPressed.current) return;
    const active = document.activeElement;
    const isFree = active === null || active === document.body || active === head.current;
    if (isFree) (head.current?.querySelector('button') ?? head.current)?.focus({ preventScroll: true });
    else if (!head.current?.contains(active)) wasPressed.current = false;
  });
  const turn = state.kind === 'working' ? state.turn : null;
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', fade)}>
      <div ref={head} tabIndex={-1} data-testid="clean-up-says" onClick={(event) => { wasPressed.current = (event.target as Element).closest('button') !== null; }} className="flex-none outline-hidden">
        <AreaHead title={<span title={words?.title}>{words?.title}{turn ? <span className="pl-2.5 text-body-lg font-normal text-[color:var(--color-text-tertiary)]">{t('turn', { at: turn.at, of: turn.of })}</span> : null}</span>}
          second={words?.lines.length ? words.lines.map((line) => <p key={line}>{line}</p>) : undefined} actions={<HeadPresses state={state} actions={actions} />} />
      </div>
      <AreaBody>{children}</AreaBody>
    </div>
  );
}
