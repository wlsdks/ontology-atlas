import { useEffect, useState, type ReactNode } from 'react';

import { Chip } from '@/shared/ui';
import { cn } from '@/shared/lib/cn';
import { copyText } from '@/shared/lib/clipboard/copy-text';

import { useHorizontalOverflowEdges } from './use-horizontal-overflow-edges';
import { holdFor } from '@/shared/lib/scheduling/delays';

/** The copy action's words, before and after a copy. */
export interface ChatCodeLabels {
  copy: string;
  copied: string;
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
    <div data-chat-code="" className="group/code relative my-3">
      <pre data-testid="talk-code-block" {...rest} {...edges} className="atlas-scroll-quiet w-full">
        {children}
      </pre>
      <span className={cn("absolute right-1.5 top-1.5 rounded-chip bg-[color:var(--color-elevated)] transition-opacity motion-reduce:transition-none", !copied && "opacity-0 focus-within:opacity-100 group-hover/code:opacity-100 pointer-coarse:opacity-100")}>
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
      </span>
    </div>
  );
}
