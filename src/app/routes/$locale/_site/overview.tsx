import { createFileRoute } from '@tanstack/react-router';
import { useTranslations } from 'use-intl';

import { FAQ_KEYS, faqStructuredData, OverviewPage } from '@/views/download';
import { JsonLd } from '@/shared/ui';

import { loadScreenMetadata } from '../../-site/load-screen-metadata';
import { MetadataTags } from '../../-site/metadata-tags';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'page',
  path: 'overview',
  title: { namespace: 'metadata', key: 'homeTitle' },
  description: { namespace: 'metadata', key: 'descriptions.home' },
  absoluteTitle: true,
};

/** The website's home: what Atlas does, with the visitor's file one press away. */
export const Route = createFileRoute('/$locale/_site/overview')({
  staticData: { head },
  loader: ({ context, params }) => loadScreenMetadata(head, params.locale, context.siteMessages),
  component: OverviewRoute,
});

function OverviewRoute() {
  const resolved = Route.useLoaderData();
  const faq = useTranslations('download.faq');
  const answers = FAQ_KEYS.map((key) => ({ question: faq(`items.${key}.q`), answer: faq(`items.${key}.a`) }));
  return (
    <>
      <MetadataTags resolved={resolved} />
      <OverviewPage />
      {/* After the page root, so the layout slot's first child is the page; search engines read JSON-LD wherever it sits. */}
      <JsonLd data={faqStructuredData(answers)} />
    </>
  );
}
