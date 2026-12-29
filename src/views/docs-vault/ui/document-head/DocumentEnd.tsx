import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { useReviewStanding } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import type { DocumentProblems } from '@/shared/lib/open-vault/validation-protocol';
import { Button } from '@/shared/ui';
import { DocsVaultBacklinks } from '@/widgets/docs-vault';
import { kindFolderAddress } from '../../lib/doc-actions/kind-folder-move';
import { useDayFormat, writtenDay } from '@/shared/lib/locale-text/use-day-format';
import { ValidationIssueRows, hasIssueRows, useMissingParts } from '../doc-frontmatter/ValidationIssueRows';
import { DOCUMENT_COLUMN } from '@/widgets/docs-vault';
import type { offMapReason } from './DocumentTop';

interface Props {
  doc: VaultDoc;
  problems: DocumentProblems | null;
  offMap: ReturnType<typeof offMapReason>;
  /** The head offers to choose a kind. */
  takesKind: boolean;
  /** The documents that name this one. */
  linkedFrom: readonly VaultDoc[];
  onNavigate: (slug: string) => void;
  /** Present where the folder takes a write. */
  acts: { onMoveToKindFolder: (target: string) => void; onGiveUid: () => void; onStillRight: () => void } | null;
  /** Present while the page draws words not in the file yet: a mark would vouch for the file's older ones. */
  onSaveFirst: (() => void) | null;
  busy: boolean;
  /** The band above asks for another act, or for the same one. */
  bandAsks: boolean;
}

/** What stands after the text: what it still lacks, who names it, and the mark a reader can leave. */
export function DocumentEnd({ doc, problems, offMap, takesKind, linkedFrom, onNavigate, acts, onSaveFirst, busy, bandAsks }: Props) {
  const t = useTranslations('docsVault.documentEnd');
  const tUnsaved = useTranslations('docsVault.unsavedMark');
  const standing = useReviewStanding(doc.slug);
  const formatDay = useDayFormat();
  // Lines that were not read decide what the rest seems to lack: they are put right first.
  const judged = problems?.unreadLine ? null : problems;
  const missing = useMissingParts(judged);
  const toFix = judged && offMap === 'noKind' ? { ...judged, issues: judged.issues.filter(({ code }) => code !== 'missing-kind') } : judged;
  const kind = typeof doc.frontmatter?.kind === 'string' ? doc.frontmatter.kind : '';
  const reviewed = standing === 'current' ? writtenDay(doc.frontmatter?.reviewed_at) : null;
  const reviewer = typeof doc.frontmatter?.reviewed_by === 'string' ? doc.frontmatter.reviewed_by.trim() : '';
  const canMark = acts !== null && !bandAsks && !problems?.unreadLine && (standing === 'not-confirmed' || standing === 'unknown');
  const rows: ReactNode[] = [
    offMap ? (
      <Row key="off-map" label={t('offMap.label')} testId="doc-off-map">
        {t(`offMap.${offMap === 'noKind' && takesKind ? 'noKindChoose' : offMap}`)}
      </Row>
    ) : null,
    missing ? <Row key="missing" label={t('missing.label')} testId="doc-missing-parts">{missing}</Row> : null,
    toFix && hasIssueRows(toFix) ? (
      <Row key="to-fix" label={t('toFix')}>
        <ValidationIssueRows
          problems={toFix}
          kindFolderTarget={kind && acts ? kindFolderAddress(doc.slug, kind) : null}
          editing={false}
          onMoveToKindFolder={acts?.onMoveToKindFolder}
          onGiveUid={acts?.onGiveUid}
        />
      </Row>
    ) : null,
    linkedFrom.length > 0 ? (
      <Row key="linked" label={t('linkedFrom')} control>
        <DocsVaultBacklinks sources={linkedFrom} onNavigate={onNavigate} />
      </Row>
    ) : null,
    reviewed ? (
      <Row key="reviewed" label={t('read.label')} testId="doc-meaning-time">
        {t(reviewer ? 'read.rightOnBy' : 'read.rightOn', { date: formatDay(reviewed.day, reviewed.timeZone), name: reviewer })}
      </Row>
    ) : canMark ? (
      <Row key="read" label={t('read.label')} control>
        <span className="flex items-center gap-3">
          {onSaveFirst ? (
            <Button size="sm" variant="outline" data-testid="doc-save-first" onClick={onSaveFirst} className="h-7 flex-none px-3">
              {tUnsaved('open')}
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={busy} data-testid="doc-review-action" onClick={acts.onStillRight} className="h-7 flex-none px-3">
              {t('read.stillRight')}
            </Button>
          )}
          <span className="min-w-0 break-keep text-[color:var(--color-text-tertiary)]">{onSaveFirst ? tUnsaved('why') : t('read.effect')}</span>
        </span>
      </Row>
    ) : null,
  ].filter(Boolean);
  if (rows.length === 0) return <div aria-hidden className="h-10" />;
  return (
    <footer data-testid="docs-end" className={cn(DOCUMENT_COLUMN, 'mt-12 pb-10')}>
      <dl className="flex flex-col gap-3.5 border-t border-[color:var(--color-divider)] pt-5 text-body leading-body">{rows}</dl>
    </footer>
  );
}

function Row({ label, testId, control = false, children }: { label: string; testId?: string; control?: boolean; children: ReactNode }) {
  return (
    <div data-testid={testId} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4">
      <dt className={cn('text-[color:var(--color-text-tertiary)]', control && 'py-1')}>{label}</dt>
      <dd className="min-w-0 break-keep text-pretty text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
