import { createFileRoute } from '@tanstack/react-router';

import { OverviewPage } from '@/views/download';

import { loadScreenMetadata } from '../../-site/load-screen-metadata';
import { MetadataTags } from '../../-site/metadata-tags';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'page',
  path: 'overview',
  title: { namespace: 'metadata', key: 'homeTitle' },
  description: { namespace: 'metadata', key: 'descriptions.home' },
  absoluteTitle: true,
  card: 'overview',
};

/** The website's home: what Atlas does, with the visitor's file one press away. */
export const Route = createFileRoute('/$locale/_site/overview')({
  staticData: { head },
  loader: ({ context, params }) => loadScreenMetadata(head, params.locale, context.siteMessages),
  component: OverviewRoute,
});

function OverviewRoute() {
  const resolved = Route.useLoaderData();
  return (
    <>
      <MetadataTags resolved={resolved} />
      <OverviewPage />
    </>
  );
}
