import { createFileRoute } from '@tanstack/react-router';

import { GuideChapterView } from '../../../-site/GuideChapterView';

/** `/guide/` draws the first chapter in place: a redirect would change the address that was shared. */
export const Route = createFileRoute('/$locale/_site/guide/')({
  loader: async ({ context, params }) => {
    // Every route's loader is in the first load, so what reads a chapter stays out of it.
    const { loadGuideChapter } = await import('../../../-site/guide-chapter');
    return loadGuideChapter({ locale: params.locale, segment: undefined, messages: context.siteMessages, buildFacts: context.buildFacts });
  },
  component: GuideEntryRoute,
});

function GuideEntryRoute() {
  return <GuideChapterView chapter={Route.useLoaderData()} />;
}
