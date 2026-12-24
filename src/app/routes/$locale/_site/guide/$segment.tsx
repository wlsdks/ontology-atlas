import { createFileRoute } from '@tanstack/react-router';

import { GUIDE_PAGES } from '@/views/gateway-doc';

import { GuideChapterView } from '../../../-site/GuideChapterView';

/** An unknown chapter draws the first one and says so; static hosting cannot answer a real 404 per chapter. */
export const Route = createFileRoute('/$locale/_site/guide/$segment')({
  staticData: { prerenderParams: () => GUIDE_PAGES.map((page) => ({ segment: page.segment })) },
  loader: async ({ context, params }) => {
    // Every route's loader is in the first load, so what reads a chapter stays out of it.
    const { loadGuideChapter } = await import('../../../-site/guide-chapter');
    return loadGuideChapter({ locale: params.locale, segment: params.segment, messages: context.siteMessages, buildFacts: context.buildFacts });
  },
  component: GuideSegmentRoute,
});

function GuideSegmentRoute() {
  return <GuideChapterView chapter={Route.useLoaderData()} />;
}
