import { useFormatter, useLocale } from 'use-intl';

import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';

import { formatCount } from '../../../lib/improve-format';
import { evidenceSessions } from '../improve-board';
import { dateAndTime, evidenceText, type ImproveT } from '../improve-text';

const DASH = '—';
const HEAD = 'py-1.5 pr-3 text-left align-bottom text-label font-normal text-[color:var(--color-text-tertiary)] last:pr-0';
const CELL = 'py-1.5 pr-3 align-top text-label last:pr-0';

/** The sessions the pattern showed in, one row each, with the subagent and the at-once count when any row has one. */
export function EvidenceTable({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  const locale = useLocale();
  const format = useFormatter();
  const agents = proposal.evidence.some((row) => row.agent !== null);
  const atOnce = proposal.kind === 'overlap';
  const sessions = evidenceSessions(proposal);
  return (
    <table className="w-full border-collapse" data-testid="harness-improve-evidence">
      <caption className="pb-1 text-left text-label text-[color:var(--color-text-tertiary)]">
        {t(sessions.total > sessions.count ? 'detail.whereSome' : 'detail.where', sessions)}
      </caption>
      <thead>
        <tr className="border-b border-[color:var(--color-divider)]">
          {agents ? <th scope="col" className={HEAD}>{t('evidence.colAgent')}</th> : null}
          <th scope="col" className={HEAD}>{t('evidence.colSession')}</th>
          <th scope="col" className={HEAD}>{t('evidence.colTime')}</th>
          <th scope="col" className={cn(HEAD, 'text-right')}>{t(`evidence.figure.${proposal.kind}`)}</th>
          {atOnce ? <th scope="col" className={cn(HEAD, 'text-right')}>{t('evidence.colPeak')}</th> : null}
        </tr>
      </thead>
      <tbody>
        {proposal.evidence.map((row) => (
          <tr key={`${row.session8}-${row.atMs}-${row.agent ?? ''}`} data-testid="harness-improve-evidence-row" className="border-b border-[color:var(--color-divider)] last:border-b-0">
            {agents ? <td className={cn(CELL, 'break-words text-[color:var(--color-text-primary)]')}>{row.agent ?? DASH}</td> : null}
            <td className={cn(CELL, 'whitespace-nowrap font-mono text-[color:var(--color-text-primary)]')}>{row.session8}</td>
            <td className={cn(CELL, 'tabular-nums text-[color:var(--color-text-secondary)]')}>{dateAndTime(format, row.atMs)}</td>
            <td className={cn(CELL, 'text-right tabular-nums text-[color:var(--color-text-primary)]')}>{evidenceText(t, proposal.kind, row.figure, locale)}</td>
            {atOnce ? (
              <td className={cn(CELL, 'text-right tabular-nums text-[color:var(--color-text-primary)]')}>
                {row.atOnce == null ? DASH : formatCount(row.atOnce, locale)}
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
