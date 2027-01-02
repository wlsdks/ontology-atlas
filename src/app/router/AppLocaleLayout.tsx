import { Outlet } from '@tanstack/react-router';
import { lazy, type ReactNode } from 'react';
import { IntlProvider, useTranslations } from 'use-intl';

import { MotionProvider } from '@/app-providers/providers/MotionProvider';
import { AppAddressFaces } from '@/app-providers/providers/AppAddressFaces';
import { AppShell } from '@/app-providers/providers/AppShell';
import { TalkProvider } from '@/app-providers/talk/TalkProvider';
import { LocalVaultProvider } from '@/entities/vault-session';
import { TaxonomyProvider } from '@/features/taxonomy';
import { OntologyLiveBaselineInit } from '@/features/vault-ontology';
import { useWorkbenchMessages, type MessageCatalog } from '@/i18n/workbench-catalog';
import type { AppLocale } from '@/i18n/locales';
import { LINUX_SHIPPED } from '@/shared/config/site/release-platforms.generated';
import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';
import { AppOnlyPage } from '@/views/app-only';
import { AgentTalkPanelKeeper } from '@/widgets/agent-talk-panel';
import { VaultAgentConversationKeeper } from '@/widgets/vault-agent-panel';

import { BackClosesLayer } from './BackClosesLayer';
import { BootFrameRemover } from './BootFrameRemover';
import { LeaveQuestion } from './LeaveQuestion';
import { LocaleDocumentChrome } from './LocaleDocumentChrome';

const PressedSessionArrival = lazy(() => import('./PressedSessionArrival').then((module) => ({ default: module.PressedSessionArrival })));
const WhileClosedArrival = lazy(() => import('./WhileClosedArrival').then((module) => ({ default: module.WhileClosedArrival })));

const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * What a plain browser shows at an app address, in the route's language. It stands outside the
 * workbench's provider, so it reads only the catalog's `appOnly` namespace; the installed app never
 * renders it.
 */
function AppOnlyFace({ locale, messages }: { locale: AppLocale; messages: MessageCatalog }) {
  return (
    <IntlProvider locale={locale} messages={{ appOnly: messages.appOnly }}>
      <BootFrameRemover />
      <AppOnlyPage locale={locale} linuxShipped={LINUX_SHIPPED} />
    </IntlProvider>
  );
}

function LocalizedToastProvider({ children }: { children: ReactNode }) {
  const t = useTranslations('nav');
  return <ToastProvider notificationsLabel={t('notificationsAriaLabel')} closeLabel={t('notificationCloseAriaLabel')}>{children}</ToastProvider>;
}

/**
 * Every app address: the workbench's providers around the screen, and beside it the page a plain
 * browser reads instead (`AppAddressFaces`). Both read the messages the routes loaded.
 */
export function AppLocaleLayout({ locale }: { locale: AppLocale }) {
  const messages = useWorkbenchMessages(locale);
  return (
    <AppAddressFaces appOnly={<AppOnlyFace locale={locale} messages={messages} />}>
      <IntlProvider locale={locale} timeZone={browserTimeZone()} messages={messages}>
        <BootFrameRemover />
        <LocaleDocumentChrome locale={locale} />
        <MotionProvider>
          <TaxonomyProvider>
            <LocalVaultProvider>
              <LocalizedToastProvider>
                <TooltipProvider delayDuration={300}>
                  <OntologyLiveBaselineInit />
                  <AgentTalkPanelKeeper />
                  <VaultAgentConversationKeeper />
                  <SilentSuspense>
                    <PressedSessionArrival />
                    <WhileClosedArrival />
                  </SilentSuspense>
                  <LeaveQuestion />
                  <BackClosesLayer />
                  <TalkProvider>
                    <AppShell>
                      <Outlet />
                    </AppShell>
                  </TalkProvider>
                </TooltipProvider>
              </LocalizedToastProvider>
            </LocalVaultProvider>
          </TaxonomyProvider>
        </MotionProvider>
      </IntlProvider>
    </AppAddressFaces>
  );
}
