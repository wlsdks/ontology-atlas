import { cn } from '@/shared/lib/cn';

import type { CauseChain } from '../lib/cause-chain';
import type { TranslateFn } from './harness-setup-item';

/**
 * The link into a node from the one before it, drawn across the column gap: an arrow along the
 * order the hook runs; a dashed amber one is broken.
 */
function Link({ broken }: { broken: boolean }) {
  return (
    <span
      aria-hidden
      data-harness-chain-link={broken ? 'broken' : 'whole'}
      className="absolute right-[calc(100%+0.25rem)] top-1/2 block h-px w-[calc(var(--chain-gap)-0.5rem)]"
    >
      <span
        className={cn(
          'absolute inset-x-0 top-0 block',
          broken
            ? 'border-t border-dashed border-[color:var(--color-amber-source-a90)]'
            : 'h-px bg-[color:var(--color-indigo-line-a40)]',
        )}
      />
      <svg viewBox="0 0 6 7" className="absolute -right-px -top-[3.5px] h-[7px] w-1.5" fill="currentColor">
        <path
          d="M0 0 6 3.5 0 7Z"
          className={broken ? 'text-[color:var(--color-amber-source-a90)]' : 'text-[color:var(--color-indigo-line-a40)]'}
        />
      </svg>
    </span>
  );
}

/**
 * When the hook fires, which config calls it, and the file it calls, as three nodes joined in run
 * order. It is a description list, so each node reads as its term and value.
 */
export function HarnessCauseChain({ chain, t }: { chain: CauseChain; t: TranslateFn }) {
  return (
    <dl
      aria-label={t('loop.chainAria')}
      data-harness-chain
      className="grid grid-cols-3 items-center gap-x-[var(--chain-gap)] [--chain-gap:1.75rem] @min-[48rem]/guide-detail:[--chain-gap:2.5rem]"
    >
      {chain.nodes.map((node, index) => (
        <div
          key={node.role}
          data-harness-chain-node={node.role}
          data-broken={node.broken || undefined}
          className={cn(
            'relative min-w-0 rounded-card border px-2.5 py-2',
            node.broken
              ? 'border-dashed border-[color:var(--color-amber-source-a90)] bg-[color:var(--color-amber-source-a08)]'
              : 'border-[color:var(--color-border-strong)] bg-[color:var(--color-canvas)]',
          )}
        >
          <dt
            className={cn(
              'text-caption leading-caption',
              node.broken ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-quaternary)]',
            )}
          >{t(`loop.chain.${node.role}`)}</dt>
          <dd title={node.value} className="truncate font-mono text-label text-[color:var(--color-text-primary)]">
            {node.value}
          </dd>
          {index > 0 ? <Link broken={chain.brokenLink === index - 1} /> : null}
        </div>
      ))}
    </dl>
  );
}
