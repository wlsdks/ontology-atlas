import { useTranslations } from 'use-intl';

import type { FolderPlace, StartedTask } from '@/shared/lib/started-work/started-work-link';

/** Where a folder is that Continue cannot go on in. */
export type LostPlace = Exclude<FolderPlace, { is: 'there' }>;

export interface PlaceWords {
  /** For the task's row in the list. */
  short: string;
  text: string;
  /** The branch, path or command the text speaks of. */
  lines: string[];
  /** The one thing to do next: none where only waiting helps. */
  next: 'takeOff' | 'copy' | 'chooseFolder' | null;
}

export const lostPlaceOf = ({ place }: StartedTask): LostPlace | null => (place === null || place.is === 'there' ? null : place);

const quoted = (path: string) => `'${path.replaceAll("'", `'\\''`)}'`;

/** What a person is told of a task whose folder is not where it was. */
export function usePlaceWords(): (task: Pick<StartedTask, 'repository' | 'folder' | 'branch' | 'fromEarlierRun'>, place: LostPlace) => PlaceWords {
  const t = useTranslations('workStatus.startWork');
  return ({ repository, folder, branch, fromEarlierRun }, place) => {
    switch (place.is) {
      case 'gone':
        if (fromEarlierRun === 'noAgentOpened') return { short: t('notStarted'), next: 'takeOff', ...(place.branchIsThere ? { text: t('place.notBegun'), lines: [branch] } : { text: t('place.notBegunNothingLeft'), lines: [] }) };
        // Git lists a folder moved by hand as it lists a deleted one, so the words hold for both.
        return { short: t('placeWord.gone'), next: 'takeOff', ...(place.branchIsThere ? { text: t('place.gone'), lines: [folder, branch] } : { text: t('place.goneWithBranch'), lines: [folder] }) };
      case 'moved':
        return { short: t('placeWord.moved'), text: t('place.moved'), lines: [`git -C ${quoted(repository)} worktree move ${quoted(place.to)} ${quoted(folder)}`], next: 'copy' };
      case 'notItsCheckout':
        return { short: t('placeWord.replaced'), text: t('place.replaced'), lines: [folder], next: 'takeOff' };
      case 'unfinished':
        return { short: t('placeWord.unfinished'), text: t('place.unfinished'), lines: [folder], next: 'takeOff' };
      case 'unknown':
        return { short: t('placeWord.unknown'), text: t('place.unknown'), lines: [], next: null };
      case 'repositoryNotFound':
        return { short: t('placeWord.repositoryNotFound'), text: t('place.repositoryNotFound'), lines: [repository], next: null };
      case 'notGranted':
        return { short: t('placeWord.notGranted'), text: t('place.notGranted'), lines: [repository], next: 'chooseFolder' };
    }
  };
}
