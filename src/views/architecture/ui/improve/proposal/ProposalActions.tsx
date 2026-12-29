import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

import type { HarnessImproveDismissMode, HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { Button, CompactCopyButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { keepPreviewText } from '../../../lib/improve-format';
import { ruleText, type ImproveT } from '../improve-text';

const NOTE = 'text-label text-[color:var(--color-text-tertiary)]';

/** Keep, or Copy under managed settings, and Skip, which asks once between Not now and Never. */
export function ProposalActions({
  proposal,
  managed,
  repoName,
  busy,
  onKeep,
  onDismiss,
  t,
}: {
  proposal: HarnessImproveProposal;
  managed: boolean;
  repoName: string;
  busy: boolean;
  onKeep: () => void;
  onDismiss: (mode: HarnessImproveDismissMode) => void;
  t: ImproveT;
}) {
  const [asking, setAsking] = useState(false);
  const copy = useCopyFeedback();
  const notNowHint = useId();
  const neverHint = useId();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {managed ? (
          <CompactCopyButton
            data-testid="harness-improve-copy"
            copied={false}
            state={copy.state}
            label={t('action.copy')}
            ariaLabel={t('action.copy')}
            onClick={() => void copy.copy(keepPreviewText(proposal.file, ruleText(t, proposal)))}
          />
        ) : (
          <Button variant="primary" size="md" busy={busy} busyLabel={t('action.keeping')} data-testid="harness-improve-keep" onClick={onKeep}>
            {t('action.keep')}
          </Button>
        )}
        <Button variant="ghost" size="md" disabled={busy} aria-expanded={asking} data-testid="harness-improve-dismiss" onClick={() => setAsking((open) => !open)}>
          {t('action.dismiss')}
          <ChevronDown size={ICON_SIZE.sm} aria-hidden />
        </Button>
      </div>
      {asking ? (
        <div className="flex flex-col items-start gap-2" data-testid="harness-improve-dismiss-choice">
          <div className="flex flex-col items-start gap-1">
            <Button variant="outline" size="sm" disabled={busy} aria-describedby={notNowHint} data-testid="harness-improve-not-now" onClick={() => onDismiss('notNow')}>
              {t('action.notNow')}
            </Button>
            <span id={notNowHint} className={NOTE}>{t('action.notNowHint')}</span>
          </div>
          <div className="flex flex-col items-start gap-1">
            <Button variant="outline" size="sm" disabled={busy} aria-describedby={neverHint} data-testid="harness-improve-never" onClick={() => onDismiss('never')}>
              {t('action.never')}
            </Button>
            <span id={neverHint} className={NOTE}>{t('action.neverHint', { target: repoName })}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
