import { cn } from '@/shared/lib/cn';

import type { CauseChain, CauseLink } from '../lib/cause-chain';
import { eventMoments, type MomentWords } from '../lib/hook-sentence';
import { Breakable, BREAKABLE } from './Breakable';
import type { TranslateFn } from './harness-setup-item';

const LINE_CLASS: Readonly<Record<CauseLink, string>> = Object.freeze({
  whole: 'border-solid border-[color:var(--color-indigo-line-a40)]',
  broken: 'border-dashed border-[color:var(--color-amber-source-a90)]',
  unchecked: 'border-dotted border-[color:var(--color-text-quaternary)]',
});

const HEAD_CLASS: Readonly<Record<CauseLink, string>> = Object.freeze({
  whole: 'text-[color:var(--color-indigo-line-a40)]',
  broken: 'text-[color:var(--color-amber-source-a90)]',
  unchecked: 'text-[color:var(--color-text-quaternary)]',
});

/**
 * The link into a node from the one before it, drawn across the gap between them: down where the
 * nodes stand one under another, right where they share a row. Dashed amber is broken, dotted
 * neutral is a link Atlas cannot check.
 */
function Link({ state }: { state: CauseLink }) {
  return (
    <span
      aria-hidden
      data-harness-chain-link={state}
      className={cn(
        'absolute bottom-[calc(100%+0.125rem)] left-5 block h-[calc(var(--chain-gap)-0.25rem)] w-0 border-l',
        '@min-[48rem]/guide-detail:bottom-auto @min-[48rem]/guide-detail:left-auto @min-[48rem]/guide-detail:right-[calc(100%+0.25rem)] @min-[48rem]/guide-detail:top-1/2',
        '@min-[48rem]/guide-detail:h-0 @min-[48rem]/guide-detail:w-[calc(var(--chain-gap)-0.5rem)] @min-[48rem]/guide-detail:border-l-0 @min-[48rem]/guide-detail:border-t',
        LINE_CLASS[state],
      )}
    >
      <svg
        viewBox="0 0 6 7"
        className={cn(
          'absolute -bottom-px -left-[3.5px] h-[7px] w-1.5 rotate-90',
          '@min-[48rem]/guide-detail:-right-px @min-[48rem]/guide-detail:-top-[4px] @min-[48rem]/guide-detail:bottom-auto @min-[48rem]/guide-detail:left-auto @min-[48rem]/guide-detail:rotate-0',
        )}
        fill="currentColor"
      >
        <path
          d="M0 0 6 3.5 0 7Z"
          className={HEAD_CLASS[state]}
        />
      </svg>
    </span>
  );
}

/**
 * When the hook fires, in words beside the name its config gives the event, which config calls it, and the file it calls, as three nodes joined in run
 * order. It is a description list, so each node reads as its term and value. A narrow panel stacks
 * them, so a path is read whole.
 */
export function HarnessCauseChain({ chain, t }: { chain: CauseChain; t: TranslateFn }) {
  return (
    <dl
      aria-label={t('loop.chainAria')}
      data-harness-chain
      className="grid gap-[var(--chain-gap)] [--chain-gap:1.25rem] @min-[48rem]/guide-detail:grid-cols-3 @min-[48rem]/guide-detail:[--chain-gap:2.5rem]"
    >
      {chain.nodes.map((node, index) => (
        <div
          key={node.role}
          data-harness-chain-node={node.role}
          data-broken={node.broken || undefined}
          className={cn(
            'relative flex min-w-0 items-baseline gap-3 rounded-card px-2.5 py-2 @min-[48rem]/guide-detail:block',
            /* Only the broken node is drawn: the links already join the others. */
            node.broken
              ? 'border border-dashed border-[color:var(--color-amber-source-a90)] bg-[color:var(--color-amber-source-a08)]'
              : 'bg-[color:var(--color-overlay-1)]',
          )}
        >
          <dt
            className={cn(
              'w-20 flex-none text-caption leading-caption',
              node.broken ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-quaternary)]',
            )}
          >{t(`loop.chain.${node.role}`)}</dt>
          <dd className={cn('min-w-0 font-mono text-label text-[color:var(--color-text-primary)]', BREAKABLE)}>
            {node.role === 'when' ? <span className="mr-2 font-sans first-letter:uppercase">{eventMoments(node.value, t as unknown as MomentWords)}</span> : null}
            <span className={cn(node.role === 'when' && 'text-[color:var(--color-text-tertiary)]')}><Breakable text={node.value} /></span>
          </dd>
          {index > 0 ? <Link state={chain.links[index - 1]!} /> : null}
        </div>
      ))}
    </dl>
  );
}
