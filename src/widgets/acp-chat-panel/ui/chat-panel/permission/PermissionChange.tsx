import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import type { ProposedChange } from '@/features/acp-session';
import { ChangedLines } from '@/shared/ui/changed-lines/changed-lines';

import { proposedLines } from './proposed-lines';

/** Letters a row of the card holds; only the height of parts not drawn yet reads it. */
const CARD_COLUMNS = 44;

/** What an edit would change, line by line, or that the agent did not say. */
export function PermissionChange({ changes }: { changes: readonly ProposedChange[] }) {
  const t = useTranslations('acpChat.permission');
  const labels = useMemo(() => ({ removed: t('changeRemovedLine'), added: t('changeAddedLine') }), [t]);
  if (changes.length === 0) {
    return (
      <p data-testid="acp-permission-change-untold" className="wrap-anywhere text-label leading-label text-[color:var(--color-status-warning)]">
        {t('changeUntold')}
      </p>
    );
  }
  return changes.map((change, index) => (
    <div key={index} data-testid="acp-permission-change" className="mt-1 grid gap-1">
      {change.before === null ? (
        <p className="text-label leading-label text-[color:var(--color-text-secondary)]">{t('changeWholeFile')}</p>
      ) : null}
      <DrawnChange change={change} labels={labels} />
    </div>
  ));
}

function DrawnChange({ change, labels }: { change: ProposedChange; labels: { added: string; removed: string } }) {
  const lines = useMemo(() => proposedLines(change), [change]);
  return (
    <div className="-mx-3 [--git-code-gutter:1.5rem]">
      <ChangedLines lines={lines} labels={labels} columns={CARD_COLUMNS} />
    </div>
  );
}
