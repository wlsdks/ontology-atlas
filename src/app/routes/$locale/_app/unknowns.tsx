import { createFileRoute } from '@tanstack/react-router';
import { redirectRetiredAddress } from '../../-redirects/redirect-retired-address';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'title-only',
  title: { namespace: 'changeBriefing', key: 'title' },
  follow: true,
};

export const Route = createFileRoute('/$locale/_app/unknowns')({
  staticData: { head },
  beforeLoad: ({ params, search, location }) =>
    redirectRetiredAddress('unknowns', { locale: params.locale, search, hash: location.hash }),
});
