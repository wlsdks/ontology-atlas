import { useNavigate } from '@tanstack/react-router';
import { LayoutGrid } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { projectAround, useOpenChoice } from '@/features/projects-folder';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { cn } from '@/shared/lib/cn';
import { ChromeChip, CHROME_CHIP_COMPACT_BELOW_XL } from '@/shared/ui/controls/chrome-chip';
import { ChromeSegment } from '@/shared/ui/controls/chrome-group';
import type { FolderCrumbPlace } from '@/shared/ui/layout/folder-crumb';
import { TITLE_BAR_CRUMB } from '@/shared/ui/layout/page-header-bar';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useProjectNews } from '../model/use-project-news';

/** The way from a project to all that are open with it, before its name; nothing for one that is open alone. */
export function AllProjectsCrumb({ place }: { place: FolderCrumbPlace }) {
  const t = useTranslations('projects.all');
  const navigate = useNavigate({ from: '/$locale' });
  const { handle } = useLocalVaultState('handle');
  const opened = useOpenChoice();
  const newsKind = useProjectNews(opened)?.kind;
  const isOne = opened === null || opened.projects.length < 2 || !handle || !projectAround(opened, getTauriVaultRootPath(handle) ?? null);
  if (isOne) return null;
  const press = { type: 'button', 'data-testid': 'all-projects-crumb', onClick: () => void navigate({ to: '/$locale/all-projects/' }) } as const;
  // A dot alone says nothing to a screen reader. Amber means that something waits for the person, so only a lost project has it.
  const news = newsKind ? <><span aria-hidden data-testid="all-projects-news-dot" className={cn('ml-1.5 inline-block size-1.5 flex-none rounded-full align-middle', newsKind === 'lost' ? 'bg-[color:var(--color-status-warning)]' : 'bg-[color:var(--color-text-tertiary)]')} /><span className="sr-only">, {t('hasNews')}</span></> : null;
  const title = <>{t('title')}{news}</>;
  if (place === 'segment') return <ChromeSegment {...press} icon={<LayoutGrid />}>{title}</ChromeSegment>;
  if (place === 'map') return <ChromeChip {...press} icon={<LayoutGrid />} className={CHROME_CHIP_COMPACT_BELOW_XL}>{title}</ChromeChip>;
  return (
    <span className="flex items-baseline gap-2 self-center pl-2">
      <button {...press} title={t('title')} className={TITLE_BAR_CRUMB}>
        {/* Over the narrow columns of Work the picture stands for the words, so that the project keeps its name. */}
        <LayoutGrid data-crumb-picture aria-hidden size={ICON_SIZE.md} className="hidden align-middle" />
        <span data-crumb-words>{t('title')}</span>
        {news}
      </button>
      <span aria-hidden className="text-body leading-body text-[color:var(--color-text-quaternary)]">/</span>
    </span>
  );
}
