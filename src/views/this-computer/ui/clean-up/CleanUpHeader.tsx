import { useLayoutEffect, useRef } from 'react';
import { Undo2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useCountUp } from '@/shared/lib/render-timing/use-count-up';
import { MOTION } from '@/shared/motion/tokens';
import { Button } from '@/shared/ui';

import type { HeaderState } from '../../model/clean-up-header';

const STRONG = 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';

function FreeSpace({ freeGb, totalGb }: { freeGb: number; totalGb: number }) {
  const t = useTranslations('thisComputer.cleanUp');
  const shown = useCountUp(freeGb, MOTION.expressive.duration * 1000, { animateChanges: true, intro: false });
  return (
    <p data-testid="clean-up-free" className="whitespace-nowrap text-body text-[color:var(--color-text-tertiary)]">
      {t.rich('free', { free: String(shown), total: String(totalGb), figure: (chunks) => <span className={`text-question leading-question ${STRONG}`}>{chunks}</span> })}
    </p>
  );
}

export interface HeaderActions {
  press: () => void;
  again: () => void;
  stop: () => void;
  putBack: () => void;
  fetch: () => void;
}

function Presses({ state, actions }: { state: HeaderState; actions: HeaderActions }) {
  const t = useTranslations('thisComputer.cleanUp');
  const status = useTranslations('workStatus');
  const git = useTranslations('atlasGit');
  const putBack = <Button size="md" variant="fill" data-testid="clean-up-put-back" onClick={actions.putBack}><Undo2 aria-hidden className="size-4" />{status('cleanup.putBack.button')}</Button>;
  if (state.kind === 'measuring') return state.canPutBack ? putBack : null;
  if (state.kind === 'ready' || state.kind === 'nothing') {
    return (
      <>
        {state.canPutBack ? putBack : null}
        {state.canFetch ? <Button size="md" variant="fill" data-testid="clean-up-fetch" onClick={actions.fetch}>{git('remoteFetch')}</Button> : null}
        {state.kind === 'ready' ? <Button size="md" variant="primary" data-testid="clean-up-press" onClick={actions.press}>{state.sizeGb > 0 ? t('press', { size: state.sizeGb }) : status(state.hasMerged ? 'cleanup.button' : 'disk.clear')}</Button> : null}
      </>
    );
  }
  if (state.kind === 'working' && state.canStop) return <Button size="md" variant="fill" data-testid="clean-up-stop" onClick={actions.stop}>{status('disk.stop')}</Button>;
  if (state.kind !== 'ended') return null;
  const { left, canPutBack } = state;
  return (
    <>
      {canPutBack ? putBack : null}
      {left ? <Button size="md" variant="fill" data-testid="clean-up-again" onClick={actions.again}>{left.sizeGb === 0 ? status('disk.clear') : t(left.why === 'failed' ? 'again' : 'press', { size: left.sizeGb })}</Button> : null}
    </>
  );
}

/** How much is free, what goes on, and the one press of the page. `space` is `null` where the disk is not told. */
export function CleanUpHeader({ state, words, space, actions }: { state: HeaderState; words: string | null; space: { freeGb: number; totalGb: number } | null; actions: HeaderActions }) {
  const t = useTranslations('thisComputer.cleanUp');
  const presses = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const wasPressed = useRef(false);
  const isQuiet = state.kind === 'measuring' || state.kind === 'checking' || state.kind === 'working' || state.kind === 'stopping' || state.kind === 'awaiting' || state.kind === 'puttingBack';
  // The pressed button leaves with its state: the keyboard goes on from the next one, unless the person moved on.
  useLayoutEffect(() => {
    if (!wasPressed.current) return;
    const active = document.activeElement;
    const isFree = active === null || active === document.body || active === heading.current;
    if (isFree) (presses.current?.querySelector('button') ?? heading.current)?.focus({ preventScroll: true });
    else if (!presses.current?.contains(active)) wasPressed.current = false;
  });
  return (
    <header className="flex h-10 items-center gap-3">
      <h2 ref={heading} tabIndex={-1} className={`text-body-lg outline-hidden ${STRONG}`}>{t('disk')}</h2>
      {space ? <FreeSpace {...space} /> : null}
      <div ref={presses} onClick={() => { wasPressed.current = true; }} className="ml-auto flex min-w-0 items-center gap-4">
        {words ? (
          <p data-testid="clean-up-says" data-state={state.kind} title={words} className={`flex min-w-0 gap-2 text-body-lg ${isQuiet ? '' : STRONG}`}>
            <span className="truncate">{words}</span>
            {state.kind === 'working' && state.turn ? <span className={`flex-none ${STRONG}`}>{t('turn', { at: state.turn.at, of: state.turn.of })}</span> : null}
          </p>
        ) : null}
        <Presses state={state} actions={actions} />
      </div>
    </header>
  );
}
