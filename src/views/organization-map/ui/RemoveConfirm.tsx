import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';

/** The confirmation names this many of the documents that name this one, then counts the rest. */
const NAMED_SHOWN = 5;

/** Asks before a document's file is removed, naming the documents whose relations would lose their end. */
export function RemoveConfirm({ title, path, namedBy, onRemove, onCancel }: {
  title: string;
  path: string;
  namedBy: readonly { slug: string; title: string }[];
  /** Rejects after saying why, so the question stays. */
  onRemove: () => Promise<void>;
  onCancel: () => void;
}) {
  const t = useTranslations('organization');
  const [removing, setRemoving] = useState(false);
  const shown = namedBy.slice(0, NAMED_SHOWN);
  const confirm = async () => {
    setRemoving(true);
    try {
      await onRemove();
    } catch {
      setRemoving(false);
    }
  };
  return (
    <div
      role="alertdialog"
      aria-label={t('map.hand.remove.title', { title })}
      data-testid="organization-map-remove-confirm"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        // While the file is being removed the question stays, so a refusal is said here too.
        if (!removing) onCancel();
      }}
      className="mx-4 mb-3 flex flex-col gap-2 rounded-chip border border-[color:var(--color-divider)] p-3"
    >
      <p className="break-words text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('map.hand.remove.title', { title })}</p>
      <p className="text-label leading-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">
        {t('map.hand.remove.file', { path })} {namedBy.length > 0 ? t('map.hand.remove.named', { count: namedBy.length }) : t('map.hand.remove.notNamed')}
      </p>
      {shown.length > 0 ? (
        <ul data-testid="organization-map-remove-named" className="flex flex-col gap-0.5 text-label leading-label text-[color:var(--color-text-secondary)]">
          {shown.map((document) => <li key={document.slug} className="truncate">{document.title}</li>)}
          {namedBy.length > shown.length ? <li className="text-[color:var(--color-text-tertiary)]">{t('map.hand.remove.more', { count: namedBy.length - shown.length })}</li> : null}
        </ul>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={removing} autoFocus data-testid="organization-map-remove-cancel">
          {t('map.hand.cancel')}
        </Button>
        <Button variant="danger" size="sm" onClick={() => void confirm()} disabled={removing} data-confirm-step data-testid="organization-map-remove-confirm-button">
          {t('map.hand.remove.action')}
        </Button>
      </div>
    </div>
  );
}
