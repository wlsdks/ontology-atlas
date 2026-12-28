import { Children, isValidElement, useEffect, useState, type ReactNode } from 'react';

import { Chip } from '@/shared/ui';
import { copyText } from '@/shared/lib/clipboard/copy-text';

import { useHorizontalOverflowEdges } from './use-horizontal-overflow-edges';
import { holdFor } from '@/shared/lib/scheduling/delays';

/** The copy action's words, before and after a copy. */
export interface ChatCodeLabels {
  copy: string;
  copied: string;
}

/** The language its fence names, or nothing. */
function languageOf(children: ReactNode): string | undefined {
  const code = Children.toArray(children).find((child) => isValidElement<{ className?: string }>(child));
  return isValidElement<{ className?: string }>(code) ? /language-(\S+)/.exec(code.props.className ?? '')?.[1] : undefined;
}

export function ChatCodeBlock({ labels, children, ...rest }: { labels: ChatCodeLabels; node?: unknown; children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const edges = useHorizontalOverflowEdges<HTMLPreElement>();
  useEffect(() => {
    if (!copied) return;
    const timer = holdFor(() => setCopied(false), 1600);
    return () => timer();
  }, [copied]);
  return (
    <div data-chat-code="" className="my-3 overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)]">
      <div className="flex h-8 items-center justify-between pl-3 pr-1">
        <span className="font-mono text-code leading-code text-[color:var(--color-text-tertiary)]">{languageOf(children)}</span>
        <Chip
          data-testid="talk-code-copy"
          size="sm"
          tone="muted"
          hoverInk="strong"
          onClick={() => {
            void copyText(edges.ref.current?.textContent ?? '').then((ok) => setCopied(ok));
          }}
        >
          {copied ? labels.copied : labels.copy}
        </Chip>
      </div>
      <pre data-testid="talk-code-block" {...rest} {...edges} className="atlas-scroll-quiet w-full">
        {children}
      </pre>
    </div>
  );
}
