import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';

import type { HeaderState } from '../../model/clean-up-header';

export interface HeadActions {
  press: () => void;
  again: () => void;
  stop: () => void;
  putBack: () => void;
}

/** What the head of the area offers in each state. */
export function HeadPresses({ state, actions }: { state: HeaderState; actions: HeadActions }) {
  const t = useTranslations('thisComputer.cleanUp');
  const status = useTranslations('workStatus');
  const putBack = 'canPutBack' in state && state.canPutBack ? <Button size="sm" variant="fill" data-testid="clean-up-put-back" onClick={actions.putBack}>{status('cleanup.putBack.button')}</Button> : null;
  if (state.kind === 'ready') return <>{putBack}<Button size="sm" variant="primary" data-testid="clean-up-press" disabled={state.isFetching} onClick={actions.press}>{status('disk.clear')}</Button></>;
  if (state.kind === 'working' && state.canStop) return <Button size="sm" variant="fill" data-testid="clean-up-stop" onClick={actions.stop}>{status('disk.stop')}</Button>;
  if (state.kind !== 'ended' || state.left === null) return putBack;
  const { sizeGb, why } = state.left;
  return (
    <>
      {putBack}
      <Button size="sm" variant="primary" data-testid="clean-up-again" onClick={actions.again}>{sizeGb === 0 ? status('disk.clear') : why === 'failed' ? t('again', { size: sizeGb }) : status('disk.clearMore', { size: sizeGb })}</Button>
    </>
  );
}
