import type { ReactNode } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useLocale } from 'use-intl';
import { useDataSourceMode } from '@/entities/vault-session';
import { appLocaleOf } from '@/i18n/locales';
import { NOT_FOUND_MESSAGES } from '@/i18n/not-found-messages';
import { useOrganizationFolderOpen } from '@/views/organization';
import { NotFoundScreen } from '@/views/terminal-state';

/**
 * A screen only an organization folder has. Switching to a codebase folder keeps the address, so the
 * app moves to that folder's map instead of a dead end; the website answers with the not-found screen.
 */
export function OrganizationOnly({ children }: { children: ReactNode }) {
  const open = useOrganizationFolderOpen();
  const local = useDataSourceMode() === 'local';
  const locale = appLocaleOf(useLocale());
  if (open !== 'codebase') return children;
  if (local) return <Navigate to="/$locale/topology/" params={{ locale }} replace />;
  return <NotFoundScreen standaloneMessages={NOT_FOUND_MESSAGES} />;
}
