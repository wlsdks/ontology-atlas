import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';

import { takesMerged, type HeaderState } from '../../model/clean-up-header';

export interface HeadActions {
  press: () => void;
  again: () => void;
  stop: () => void;
}

/** What the head of the area offers in each state. */
export function HeadPresses({ state, actions }: { state: HeaderState; actions: HeadActions }) {
  const t = useTranslations('thisComputer.cleanUp');
  const status = useTranslations('workStatus');
  if (state.kind === 'ready') return <Button size="sm" variant="primary" data-testid="clean-up-press" disabled={state.isFetching} onClick={actions.press}>{takesMerged(state.takes) ? t('cleanUp') : status('disk.clear')}</Button>;
  if (state.kind === 'checking' || (state.kind === 'working' && state.canStop)) return <Button size="sm" variant="fill" data-testid="clean-up-stop" onClick={actions.stop}>{status('disk.stop')}</Button>;
  if (state.kind !== 'ended' || state.left === null) return null;
  const { sizeGb, why, hasMerged } = state.left;
  return (
    <Button size="sm" variant="primary" data-testid="clean-up-again" onClick={actions.again}>{hasMerged ? t('goOn') : sizeGb === 0 || (why === 'changed' && state.gainedGb === null) ? status('disk.clear') : why === 'failed' ? t('again', { size: sizeGb }) : status('disk.clearMore', { size: sizeGb })}</Button>
  );
}
