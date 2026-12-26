import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Components } from 'react-markdown';

import { cn } from '@/shared/lib/cn';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';

import { drawsWhole } from '../../../model/work/plan-letters';

export const Address = ({ of }: { of: string }) => <span className="wrap-anywhere text-[color:var(--color-text-tertiary)]"> ({of})</span>;

/** A plan leads nowhere and loads nothing: each address is there to be read. */
const PLAN_COMPONENTS: Components = {
  a: ({ href = '', children }) => <>{children}{String(children) === href || `http://${String(children)}` === href ? null : <Address of={href} />}</>,
  img: ({ alt, src }) => <>{alt}<Address of={String(src ?? '')} /></>,
};

/** A plan as its Markdown reads, or as `source` where drawing it would leave a letter of it out. */
export function PlanText({ plan, source }: { plan: string; source: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [cutPlan, setCutPlan] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (box.current && !drawsWhole(plan, box.current.textContent)) setCutPlan(plan);
  }, [plan]);
  if (cutPlan === plan) return source;
  return <div ref={box} className={cn(CHAT_MARKDOWN, 'max-w-(--measure-prose)')}><ChatMarkdown text={plan} components={PLAN_COMPONENTS} /></div>;
}
