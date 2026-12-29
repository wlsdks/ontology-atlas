import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { agentProductName } from '@/entities/agent-usage';

import type { Condition } from '../model/ticket-parts';

/** `joined`: a place that must not change, taken into the scope later. */
type MarkOf = Condition['result'] | 'joined';

const RESULTS: Readonly<Record<MarkOf, ReactNode>> = {
  joined: (
    <>
      <circle cx="7" cy="7" r="6.5" className="fill-[color:var(--color-overlay-3)]" />
      <path d="M7 4.4v5.2M4.4 7h5.2" strokeWidth="1.6" className="stroke-[color:var(--color-text-tertiary)]" />
    </>
  ),
  met: (
    <>
      <circle cx="7" cy="7" r="7" className="fill-[color:var(--color-status-success)] opacity-25" />
      <path d="M4 7.3l2.1 2.1L10.2 5" strokeWidth="1.6" className="stroke-[color:var(--color-status-success)]" />
    </>
  ),
  'said-met': (
    <>
      <circle cx="7" cy="7" r="6.5" className="fill-[color:var(--color-overlay-3)]" />
      <path d="M4.4 7h5.2" strokeWidth="1.6" className="stroke-[color:var(--color-text-tertiary)]" />
    </>
  ),
  'not-met': (
    <>
      <circle cx="7" cy="7" r="7" className="fill-[color:var(--color-status-danger)] opacity-25" />
      <path d="M4.8 4.8l4.4 4.4M9.2 4.8L4.8 9.2" strokeWidth="1.6" className="stroke-[color:var(--color-status-danger)]" />
    </>
  ),
  'not-checked': <circle cx="7" cy="7" r="5.9" strokeWidth="1.5" strokeDasharray="2.3 2.33" strokeLinecap="butt" className="stroke-[color:var(--color-text-primary)]" />,
  open: <circle cx="7" cy="7" r="5.9" strokeWidth="1.5" className="stroke-[color:var(--color-overlay-3)]" />,
};

/** What became of a condition, by its shape. */
export const ResultMark = ({ result }: { result: MarkOf }) => (
  <svg aria-hidden data-result={result} width="16" height="16" viewBox="0 0 14 14" fill="none" strokeLinecap="round" strokeLinejoin="round" className="mt-0.75 flex-none">{RESULTS[result]}</svg>
);

/** The arc of an agent at work, as Work's rows draw it. */
export const WorksArc = () => (
  <svg aria-hidden width="13" height="13" viewBox="0 0 14 14" fill="none" strokeLinecap="round" className="motion-work-spin flex-none">
    <circle cx="7" cy="7" r="5.6" strokeWidth="1.8" className="stroke-[color:var(--color-overlay-3)]" />
    <path d="M7 1.4a5.6 5.6 0 0 1 5.6 5.6" strokeWidth="1.8" className="stroke-[color:var(--terminal-blue)]" />
  </svg>
);

/** Who wrote the line it ends, where that was another agent than the ticket's own. */
export function ByAgent({ agent }: { agent: string | null }) {
  const t = useTranslations('tickets');
  if (agent === null) return null;
  return <>{' '}<span className="ml-1 whitespace-nowrap text-body font-normal text-[color:var(--color-text-tertiary)]">{t('byAgent', { agent: agentProductName(agent) ?? agent })}</span></>;
}
