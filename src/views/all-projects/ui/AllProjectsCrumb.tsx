import { useNavigate } from '@tanstack/react-router';
import { LayoutGrid } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { projectAround, useOpenChoice } from '@/features/projects-folder';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { ChromeChip, CHROME_CHIP_COMPACT_BELOW_XL } from '@/shared/ui/controls/chrome-chip';
import { ChromeSegment } from '@/shared/ui/controls/chrome-group';
import type { FolderCrumbPlace } from '@/shared/ui/layout/folder-crumb';
import { TITLE_BAR_CRUMB } from '@/shared/ui/layout/page-header-bar';

/** The way from a project to all that are open with it, before its name; nothing for one that is open alone. */
export function AllProjectsCrumb({ place }: { place: FolderCrumbPlace }) {
  const t = useTranslations('projects.all');
  const navigate = useNavigate({ from: '/$locale' });
  const { handle } = useLocalVaultState('handle');
  const opened = useOpenChoice();
  const isOne = opened === null || opened.projects.length < 2 || !handle || !projectAround(opened, getTauriVaultRootPath(handle) ?? null);
  if (isOne) return null;
  const press = { type: 'button', 'data-testid': 'all-projects-crumb', onClick: () => void navigate({ to: '/$locale/all-projects/' }) } as const;
  if (place === 'segment') return <ChromeSegment {...press} icon={<LayoutGrid />}>{t('title')}</ChromeSegment>;
  if (place === 'map') return <ChromeChip {...press} icon={<LayoutGrid />} className={CHROME_CHIP_COMPACT_BELOW_XL}>{t('title')}</ChromeChip>;
  return (
    <span className="flex items-baseline gap-2 self-center pl-2">
      <button {...press} className={TITLE_BAR_CRUMB}>{t('title')}</button>
      <span aria-hidden className="text-body leading-body text-[color:var(--color-text-quaternary)]">/</span>
    </span>
  );
}
