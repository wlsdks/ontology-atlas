import type { ReactNode } from 'react';

import { CloseButton } from '../controls/close-button';

/**
 * A dock's header: a caption, the subject as its title, and the close button, with room for one
 * more header action before it.
 */
export function AgentDockHeader({
  title,
  caption,
  closeLabel,
  onClose,
  testId,
  closeTestId,
  actions = null,
}: {
  title: string;
  caption?: string;
  closeLabel: string;
  onClose: () => void;
  testId: string;
  closeTestId: string;
  actions?: ReactNode;
}) {
  return (
    <header data-testid={testId} className="flex shrink-0 items-end justify-between gap-x-4 pb-3">
      <div className="min-w-0 flex-1">
        {caption ? <p className="text-caption text-[color:var(--color-text-secondary)]">{caption}</p> : null}
        <h2 className="break-keep text-title font-[var(--font-weight-signature)] leading-title text-[color:var(--color-text-primary)]">
          {title}
        </h2>
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          <CloseButton label={closeLabel} data-testid={closeTestId} onClick={onClose} />
        </div>
      ) : (
        <CloseButton label={closeLabel} data-testid={closeTestId} onClick={onClose} />
      )}
    </header>
  );
}
