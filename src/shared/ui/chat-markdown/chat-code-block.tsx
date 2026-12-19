import { useEffect, useState, type ReactNode } from 'react';

import { Chip } from '@/shared/ui';
import { copyText } from '@/shared/lib/clipboard/copy-text';

import { useHorizontalOverflowEdges } from './use-horizontal-overflow-edges';
import { afterDelay } from '@/shared/lib/scheduling/sleep';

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
    const timer = afterDelay(() => setCopied(false), 1600);
    return () => timer();
  }, [copied]);
  return (
    <div className="my-2 grid gap-1 justify-items-start">
      <pre data-testid="acp-chat-code-block" {...rest} {...edges} className="atlas-scroll-quiet w-full">
        {children}
      </pre>
      <Chip
        data-testid="acp-chat-code-copy"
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
  );
}
