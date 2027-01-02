import { useTranslations } from 'use-intl';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';

import { isOpen } from '../../model/work/task-terminals';
import { CopyWords } from './CopyWords';
import { offersTakeOff, type PlaceWords } from './use-place-words';
import { BringBack } from './worktree-card/BringBack';

export interface PlaceActionProps {
  task: StartedTask;
  place: PlaceWords;
  onChooseFolder: () => void;
  onTakeOff: () => void;
}

/** What the person can do about a task whose folder is not where it was. */
export function PlaceAction({ task, place, onChooseFolder, onTakeOff }: PlaceActionProps) {
  const t = useTranslations('workStatus.startWork');
  if (place.next === 'copy') return <CopyWords text={place.lines[0]!.text} word={t('copyCommand')} />;
  if (place.next === 'chooseFolder') return <Button size="xs" variant="primary" data-testid="work-choose-folder" className="flex-none" onClick={onChooseFolder}>{t('chooseFolder')}</Button>;
  if (place.next === 'bringBack') return <BringBack task={task.id} />;
  // While a terminal of it is open, End comes first.
  if (!offersTakeOff(place) || isOpen(task)) return null;
  return <Button size="xs" variant={place.next === 'takeOff' ? 'primary' : 'outline'} data-testid="work-take-off-lost" className="flex-none" onClick={onTakeOff}>{t('takeOff')}</Button>;
}
