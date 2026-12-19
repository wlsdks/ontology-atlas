import { createFileRoute, notFound, Outlet } from '@tanstack/react-router';

import { InstallLinkArrivals } from '@/app-providers/router/InstallLinkArrivals';
import { isAppLocale } from '@/i18n/locales';

/**
 * The language is the first path segment, parsed to an `AppLocale` for every route below; any other
 * value is an address no screen has.
 */
export const Route = createFileRoute('/$locale')({
  params: {
    parse: ({ locale }) => {
      if (!isAppLocale(locale)) throw notFound();
      return { locale };
    },
    stringify: ({ locale }) => ({ locale }),
  },
  component: LocaleRoute,
});

function LocaleRoute() {
  return (
    <>
      <InstallLinkArrivals />
      <Outlet />
    </>
  );
}
