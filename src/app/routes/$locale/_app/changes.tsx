import { createFileRoute } from '@tanstack/react-router';
import { reviewSearch } from '@/shared/lib/navigation/screen-searches';
import { ChangeBriefingPage } from '@/views/change-briefing';
import { useLibraryRounds } from '@/views/library';
import { UnknownsPage, useUnverifiedCount } from '@/views/unknowns';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'changes',
  title: { namespace: 'changeBriefing', key: 'title' },
  description: { namespace: 'changeBriefing', key: 'intro' },
};

export const Route = createFileRoute('/$locale/_app/changes')({ staticData: { head }, validateSearch: reviewSearch, component: ChangesRoute });

function ChangesRoute() {
  const { view, line, commit, files, read } = Route.useSearch();
  const unverifiedCount = useUnverifiedCount();
  return (
    <>
      <ScreenTitle head={head} />
      <ChangeBriefingPage
        runner={useLibraryRounds()}
        addressedTab={view}
        addressedStep={{ commit, files }}
        addressedRead={read}
        unverified={{ count: unverifiedCount, render: (frame) => <UnknownsPage frame={frame} search={{ line }} /> }}
      />
    </>
  );
}
