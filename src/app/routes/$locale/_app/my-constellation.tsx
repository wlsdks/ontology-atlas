import { createFileRoute } from '@tanstack/react-router';
import { MyConstellationPage } from '@/views/my-constellation';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'my-constellation',
  title: { namespace: 'myConstellation', key: 'title' },
  description: { namespace: 'myConstellation', key: 'lede' },
};

export const Route = createFileRoute('/$locale/_app/my-constellation')({ staticData: { head }, component: MyConstellationRoute });

function MyConstellationRoute() {
  return (
    <>
      <ScreenTitle head={head} />
      <MyConstellationPage />
    </>
  );
}
