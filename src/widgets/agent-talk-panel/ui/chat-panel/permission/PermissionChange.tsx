import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut, type ProposedChange, type ProposedEdit } from '@/features/agent-talk';
import { MOST_LINES, StepChange } from '@/shared/ui/agent-dock/step-lines';
import { ChangedLines } from '@/shared/ui/changed-lines/changed-lines';
import { linesBetween } from '@/shared/ui/changed-lines/lines-between';

/** Letters a row of the card holds; only the height of parts not drawn yet reads it. */
const CARD_COLUMNS = 44;

const NOTE = 'wrap-anywhere text-label leading-label text-[color:var(--color-text-secondary)]';
const WARNING = 'wrap-anywhere text-label leading-label text-[color:var(--color-status-warning)]';

/** What an edit would change, line by line, or what the agent did not say of it. `namedAbove`: the one file the card already names. */
export function PermissionChange({ edit: { changes, saysMore }, namedAbove }: { edit: ProposedEdit; namedAbove: string | null }) {
  const t = useTranslations('agentTalk.permission');
  const labels = useMemo(() => ({ removed: t('changeRemovedLine'), added: t('changeAddedLine') }), [t]);
  return <>
    {changes.map((change, index) => (
      <div key={index} data-testid="talk-permission-change" className="mt-1 grid gap-1">
        {change.path !== null && change.path !== namedAbove ? <p className="break-all font-mono text-label leading-label text-[color:var(--color-text-primary)]">{spelledOut(change.path)}</p> : null}
        {change.isWholeFile && change.after === '' ? <p className={WARNING}>{t('changeEmptiesFile')}</p>
          : change.isWholeFile ? <p className={NOTE}>{t(change.before === null ? 'changeWholeFile' : 'changeWholeFileAgainst')}</p> : null}
        {change.isEverywhere ? <p className={NOTE}>{t('changeEverywhere')}</p> : null}
        {change.before === null && change.after === '' ? null : <DrawnChange change={change} labels={labels} sameText={t('changeSameText')} />}
      </div>
    ))}
    {changes.length === 0 || saysMore ? (
      <p data-testid="talk-permission-change-untold" className={WARNING}>{t(changes.length === 0 ? 'changeUntold' : 'changeSaysMore')}</p>
    ) : null}
  </>;
}

function DrawnChange({ change, labels, sameText }: { change: ProposedChange; labels: { added: string; removed: string }; sameText: string }) {
  const lines = useMemo(() => linesBetween(change), [change]);
  if (lines.length === 0) return <p className={NOTE}>{sameText}</p>;
  return (
    <div className="-mx-3 [--git-code-gutter:1.5rem]">
      {/* What is asked is shown whole: a long change is drawn part by part as it is read. */}
      {lines.length > MOST_LINES ? <ChangedLines lines={lines} labels={labels} columns={CARD_COLUMNS} /> : <StepChange before={change.before} after={change.after} labels={labels} />}
    </div>
  );
}
