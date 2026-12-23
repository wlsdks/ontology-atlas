import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import type { GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { Button, RowButton, Surface } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { GrayAreaCandidate } from '../model/candidates';
import { evidenceText } from '../model/evidence-text';
import { CODE, DatesNote, DIVIDER, NOTE, PANEL_ROW, PathText, useDays } from './panel-parts';

const VALUE = 'min-w-0 break-words text-label leading-label text-[color:var(--map-panel-text-secondary)]';

/** Enough of a digest to tell two apart; Copy evidence gives it whole. */
const shortDigest = (digest: string) => digest.replace(/^(.{8}).*(.{7})$/, '$1…$2');

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <><dt className={NOTE}>{label}</dt><dd className={VALUE}>{children}</dd></>;
}

/** What was read, when and what was not, folded at the foot of the panel. */
export function CheckEvidence({ snapshot, sourcePath, rows }: { snapshot: GrayAreaSnapshot; sourcePath: string; rows: readonly GrayAreaCandidate[] }) {
  const t = useTranslations('grayArea');
  const { moment } = useDays();
  const [open, setOpen] = useState(false);
  const [told, setTold] = useState<'evCopied' | 'copyFailed' | null>(null);
  const cited = new Set(rows.flatMap((row) => row.sourcePaths));
  const files = snapshot.witnesses.filter((file) => cited.has(file.path) && file.fullFileSha256);
  const { coverage } = snapshot;
  return (
    <div className={cn('shrink-0 border-t', DIVIDER)}>
      <RowButton aria-expanded={open} data-testid="gray-area-evidence"
        className={cn(PANEL_ROW, 'min-h-11 px-4 py-0 text-body leading-body text-[color:var(--map-panel-text-secondary)]')} onClick={() => setOpen(!open)}>
        <span className="min-w-0 flex-1">{t('evidence')}</span>
        <ChevronDown size={ICON_SIZE.sm} aria-hidden className={cn('shrink-0', open && 'rotate-180')} />
      </RowButton>
      <Surface open={open} motion="overlay" className="px-4 pb-4">
        <dl className="atlas-scroll-quiet grid max-h-64 grid-cols-[72px_minmax(0,1fr)] gap-x-3 gap-y-2 overflow-y-auto">
          <Row label={t('evAt')}>{moment(snapshot.measuredAt)}</Row>
          <Row label={t('evFolder')}><PathText path={sourcePath} /></Row>
          <Row label={t('evRead')}>{coverage.importsAvailable ? t('evReadV', { count: coverage.filesScanned }) : t('scanUnavailable')}</Row>
          {files.length > 0 ? (
            <Row label="SHA-256">
              {files.map((file) => (
                <span key={file.path} className={cn(CODE, 'block break-words')} title={file.path}>
                  {file.path.split('/').at(-1)} {shortDigest(file.fullFileSha256!)}
                </span>
              ))}
            </Row>
          ) : null}
          <Row label={t('evNot')}>{t('evNotV')}<DatesNote coverage={coverage} className="mt-1 block" />{coverage.importsLimited || coverage.readsLimited ? <span className="mt-1 block">{t('limited')}</span> : null}</Row>
        </dl>
        <div className="mt-3 flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => void copyText(evidenceText(snapshot, sourcePath, files)).then((copied) => setTold(copied ? 'evCopied' : 'copyFailed'))}>{t('evCopy')}</Button>
          <span role="status" className={NOTE}>{told ? t(told) : null}</span>
        </div>
      </Surface>
    </div>
  );
}
