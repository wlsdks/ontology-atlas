import { useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useTranslations } from 'use-intl';

import { MacHandBoard, useHandState } from '@/features/mac-hand';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { PageHeaderBar } from '@/shared/ui';

/** Agents' use of this Mac's apps. An address kept from a build with the hand opens Agents in one without it. */
export function AtlasHandPage() {
  const t = useTranslations('macHand');
  const navigate = useNavigate({ from: '/$locale' });
  const isMissing = useHandState()?.isOffered === false;
  useEffect(() => {
    if (isMissing) void navigate({ ...DESTINATION_ADDRESS.agents, replace: true });
  }, [isMissing, navigate]);
  return (
    <main id="main" tabIndex={-1} data-testid="atlas-hand-page" className="flex flex-1 flex-col">
      <PageHeaderBar frame="page" title={t('name')} />
      <MacHandBoard />
    </main>
  );
}
