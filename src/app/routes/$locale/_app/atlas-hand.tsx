import { createFileRoute } from '@tanstack/react-router';
import { AtlasHandPage } from '@/views/atlas-hand';
import { ScreenTitle } from '../../-site/ScreenTitle';
import type { ScreenHead } from '../../-site/screen-metadata';

const head: ScreenHead = {
  kind: 'card',
  path: 'atlas-hand',
  title: { namespace: 'macHand', key: 'name' },
  description: { namespace: 'macHand', key: 'lede' },
};

export const Route = createFileRoute('/$locale/_app/atlas-hand')({ staticData: { head }, component: AtlasHandRoute });

function AtlasHandRoute() {
  return (
    <>
      <ScreenTitle head={head} />
      <AtlasHandPage />
    </>
  );
}
