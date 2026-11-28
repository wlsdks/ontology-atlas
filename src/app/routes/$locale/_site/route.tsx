import { createFileRoute } from '@tanstack/react-router';

import { SiteLocaleLayout } from '@/app-providers/router/SiteLocaleLayout';
/** The website's pages, which open no folder and so carry no vault. They read only the paths of `SITE_MESSAGE_PATHS`. */
export const Route = createFileRoute('/$locale/_site')({
  beforeLoad: async ({ context, params }) => ({ siteMessages: await context.buildFacts.siteMessages(params.locale) }),
  component: SiteRoute,
});

function SiteRoute() {
  const { locale } = Route.useParams();
  const { siteMessages } = Route.useRouteContext();
  return <SiteLocaleLayout locale={locale} messages={siteMessages} />;
}
