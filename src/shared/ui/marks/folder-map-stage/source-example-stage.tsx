import type { OrganizationType } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { OrganizationTypeGlyph } from '../organization-type-glyph';

/** One sentence of a source: the file it stands in, who said it and when, and the type of document it is recorded as. */
export interface SourceExampleLine {
  file: string;
  quote: string;
  said: string;
  type: OrganizationType;
  typeLabel: string;
}

const ROW_HEIGHT_PX = 66;
const ROW_GAP_PX = 44;

/**
 * How sources become an organization's record, for a person who has read none yet: each sentence
 * of a note or a mail, with who said it and when, led to the type of document that keeps it.
 */
export function SourceExampleStage({ lines }: { lines: readonly SourceExampleLine[] }) {
  return (
    <ol
      data-testid="source-example-stage"
      className="grid w-full max-w-[640px] list-none grid-cols-[minmax(0,320px)_minmax(24px,1fr)_32px_minmax(0,max-content)] items-center gap-x-3 p-0"
      style={{ rowGap: ROW_GAP_PX, gridAutoRows: ROW_HEIGHT_PX }}
    >
      {lines.map((line) => (
        <li key={line.type} data-type={line.type} className="contents">
          <div className="flex h-full min-w-0 flex-col justify-center rounded-chip border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] px-3.5">
            <span className="truncate font-mono text-label text-[color:var(--color-text-quaternary)]">{line.file}</span>
            <span className="truncate text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{line.quote}</span>
            <span className="truncate text-label text-[color:var(--color-text-secondary)]">{line.said}</span>
          </div>
          <span aria-hidden className="h-px border-t border-dashed border-[color:var(--door-stage-edge)]" />
          <span aria-hidden className="grid size-8 place-items-center rounded-chip border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)]">
            <OrganizationTypeGlyph type={line.type} size={16} />
          </span>
          <span className="text-label text-[color:var(--color-text-tertiary)]">{line.typeLabel}</span>
        </li>
      ))}
    </ol>
  );
}
