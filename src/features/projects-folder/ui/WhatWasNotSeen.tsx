import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { Found } from '@/shared/contract/projects-folder';
import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import { TextPress } from '@/shared/ui/controls/text-press';

/** A line for each thing that kept the look from seeing all of the folder; nothing where it saw all. */
export function WhatWasNotSeen({ found, onShowSettings }: { found: Found; onShowSettings: () => void }) {
  const t = useTranslations('projects.choose');
  const isMac = hostPlatformFrom(navigator.userAgent) === 'macos';
  const ended = found.stage.kind === 'done' ? found.stage.ended : 'whole';
  const lines: ReactNode[] = [
    ended === 'stopped' ? t('partStopped') : null,
    ended === 'too-many' ? t('partMany', { count: found.looked }) : null,
    ended === 'too-slow' ? t('partTooSlow') : null,
    ended !== 'too-slow' && found.slow > 0 ? t('partSlow', { count: found.slow }) : null,
    found.isDeeper ? t('partDeeper') : null,
  ].filter((line) => line !== null);
  if (lines.length === 0 && found.refused === 0) return null;
  return (
    <div className="mt-3 text-body text-[color:var(--color-text-tertiary)]" data-testid="projects-window-not-seen">
      {found.refused > 0 ? (
        <p>
          {t(isMac ? 'partRefused' : 'partRefusedOther', { count: found.refused })}
          {isMac ? <> <TextPress lead onClick={onShowSettings}>{t('allow')}</TextPress></> : null}
        </p>
      ) : null}
      {lines.map((line, at) => <p key={at}>{line}</p>)}
    </div>
  );
}
