import type { ReactNode, Ref } from 'react';
import { useTranslations } from 'use-intl';

import { CloseButton } from '../controls/close-button';
import { OntologyMapKindGlyph } from '../ontology-node/map-kind-glyph';

const KNOWN_KINDS = ['project', 'domain', 'capability', 'element', 'document', 'vault-readme'];

/**
 * The map dock's header: the subject's kind (or the plain caption) above the subject itself, the
 * close button pinned top right, and room for one more action beside it.
 */
export function ConversationHeader({
  caption,
  title,
  subjectKind = null,
  closeLabel,
  onClose,
  closeRef,
  closeTestId,
  eyebrowTestId,
  actions = null,
}: {
  caption: string;
  title: string;
  subjectKind?: string | null;
  closeLabel: string;
  onClose: () => void;
  closeRef?: Ref<HTMLButtonElement>;
  closeTestId: string;
  eyebrowTestId: string;
  actions?: ReactNode;
}) {
  const kindLabel = useTranslations('kinds');
  return (
    <header className={`relative flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-2 ${actions ? 'pr-16' : 'pr-8'}`}>
      <div className="min-w-0 flex-1 basis-36">
        <p data-testid={eyebrowTestId} className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
          {subjectKind
            ? <span className="inline-flex items-center gap-1 text-[color:var(--color-text-tertiary)]"><OntologyMapKindGlyph kind={subjectKind} size={11} />{kindLabel(KNOWN_KINDS.includes(subjectKind) ? subjectKind : 'unknown')}</span>
            : <span>{caption}</span>}
        </p>
        <h2 className="break-words text-title font-[var(--font-weight-strong)]">{title}</h2>
      </div>
      {actions ? (
        <div className="absolute right-0 top-1 flex items-center gap-1">
          {actions}
          <CloseButton ref={closeRef} data-testid={closeTestId} label={closeLabel} onClick={onClose} />
        </div>
      ) : (
        <CloseButton ref={closeRef} data-testid={closeTestId} className="absolute right-0 top-1" label={closeLabel} onClick={onClose} />
      )}
    </header>
  );
}
