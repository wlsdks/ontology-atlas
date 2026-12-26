import type { ReactNode, Ref } from 'react';

import { CloseButton } from '../controls/close-button';
import { OntologyMapKindGlyph } from '../ontology-node/map-kind-glyph';

const KNOWN_KINDS = ['project', 'domain', 'capability', 'element', 'document', 'vault-readme'];

/** The `kinds` message that names a subject's kind; a kind the app does not know reads as unknown. */
export const subjectKindMessageKey = (kind: string) => (KNOWN_KINDS.includes(kind) ? kind : 'unknown');

/**
 * The map dock's header: the subject's kind (or the plain caption) above the subject itself, the
 * close button pinned top right, and room for one more action beside it.
 */
export function ConversationHeader({
  caption,
  title,
  subject = null,
  closeLabel,
  onClose,
  closeRef,
  closeTestId,
  eyebrowTestId,
  actions = null,
  folds = false,
  isPlain = false,
}: {
  caption: string;
  title: string;
  /** The subject's kind and its name in the screen's language, shown instead of the caption. */
  subject?: { kind: string; label: string } | null;
  closeLabel: string;
  onClose: () => void;
  closeRef?: Ref<HTMLButtonElement>;
  closeTestId: string;
  eyebrowTestId: string;
  actions?: ReactNode;
  folds?: boolean;
  /** The title alone on one line of 22 px, as the app's talk has it. */
  isPlain?: boolean;
}) {
  if (isPlain) {
    return (
      <header className={`relative flex h-[22px] shrink-0 items-center ${actions ? 'pr-16' : 'pr-8'}`}>
        <h2 title={title} className="min-w-0 truncate text-body-lg font-[var(--font-weight-emphasis)] leading-body-lg">{title}</h2>
        <div className="absolute right-0 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {actions}
          <CloseButton ref={closeRef} folds={folds} data-testid={closeTestId} label={closeLabel} onClick={onClose} />
        </div>
      </header>
    );
  }
  return (
    <header className={`relative flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-2 ${actions ? 'pr-16' : 'pr-8'}`}>
      <div className="min-w-0 flex-1 basis-36">
        <p data-testid={eyebrowTestId} className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
          {subject
            ? <span className="inline-flex items-center gap-1 text-[color:var(--color-text-tertiary)]"><OntologyMapKindGlyph kind={subject.kind} size={11} />{subject.label}</span>
            : <span>{caption}</span>}
        </p>
        <h2 className="break-words text-title font-[var(--font-weight-strong)]">{title}</h2>
      </div>
      {actions ? (
        <div className="absolute right-0 top-1 flex items-center gap-1">
          {actions}
          <CloseButton ref={closeRef} folds={folds} data-testid={closeTestId} label={closeLabel} onClick={onClose} />
        </div>
      ) : (
        <CloseButton ref={closeRef} folds={folds} data-testid={closeTestId} className="absolute right-0 top-1" label={closeLabel} onClick={onClose} />
      )}
    </header>
  );
}
