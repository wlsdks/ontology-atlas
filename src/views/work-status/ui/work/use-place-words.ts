import { useTranslations } from 'use-intl';

import type { FolderPlace, StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { StageLine } from './StageLines';

/** Where a folder is that Continue cannot go on in. */
export type LostPlace = Exclude<FolderPlace, { is: 'there' }>;

export interface PlaceWords {
  /** For the task's row in the list. */
  short: string;
  text: string;
  /** The branch, path or command the text speaks of. */
  lines: StageLine[];
  /** The one thing to do next: none where only waiting helps. `mayTakeOff` where the words advise something else first. */
  next: 'takeOff' | 'mayTakeOff' | 'copy' | 'chooseFolder' | 'bringBack' | null;
}

export const lostPlaceOf = ({ place }: StartedTask): LostPlace | null => (place === null || place.is === 'there' ? null : place);

/** Whether the folder is known to be no longer there, which holds for an agent that still runs in it too. */
export const isFolderAway = ({ place }: StartedTask): boolean => place !== null && (place.is === 'gone' || place.is === 'moved' || place.is === 'notItsCheckout');

/** The person cleared its folder away: it is missing because of that, and comes back with a press. */
export const isTidiedAway = ({ place, tidied }: Pick<StartedTask, 'place' | 'tidied'>): boolean => place?.is === 'gone' && tidied !== null;

export const offersTakeOff = ({ next }: PlaceWords): boolean => next === 'takeOff' || next === 'mayTakeOff';

const quoted = (path: string) => `'${path.replaceAll("'", `'\\''`)}'`;

/** What a person is told of a task whose folder is not where it was. */
export function usePlaceWords(): (task: Pick<StartedTask, 'repository' | 'folder' | 'branch' | 'fromEarlierRun' | 'tidied'>, place: LostPlace) => PlaceWords {
  const t = useTranslations('workStatus.startWork');
  return ({ repository, folder, branch, fromEarlierRun, tidied }, place) => {
    const at = { label: t('folder'), text: folder };
    const holds = { label: t('branch'), text: branch };
    const inRepository = { label: t('folder'), text: repository };
    switch (place.is) {
      case 'gone':
        if (tidied) return { short: t('placeWord.tidied'), text: t('place.tidied', { count: tidied.files }), lines: [holds], next: 'bringBack' };
        if (fromEarlierRun === 'noAgentOpened') return { short: t('notStarted'), next: 'takeOff', ...(place.branchIsThere ? { text: t('place.notBegun'), lines: [holds] } : { text: t('place.notBegunNothingLeft'), lines: [] }) };
        // Git lists a folder moved by hand as it lists a deleted one, so the words hold for both.
        return { short: t('placeWord.gone'), ...(place.branchIsThere ? { text: t('place.gone'), lines: [at, holds], next: 'mayTakeOff' } : { text: t('place.goneWithBranch'), lines: [at], next: 'takeOff' }) };
      case 'moved':
        return { short: t('placeWord.moved'), text: t('place.moved'), lines: [{ text: `git -C ${quoted(repository)} worktree move ${quoted(place.to)} ${quoted(folder)}` }], next: 'copy' };
      case 'notItsCheckout':
        // Taking the task off is refused while its files are held; with the way free, the place is `gone`.
        if (tidied) return { short: t('placeWord.inTheWay'), text: t('place.inTheWay', { count: tidied.files }), lines: [at], next: null };
        return { short: t('placeWord.replaced'), text: t('place.replaced'), lines: [at], next: 'takeOff' };
      case 'unfinished':
        return { short: t('placeWord.unfinished'), text: t('place.unfinished'), lines: [at], next: 'takeOff' };
      case 'unknown':
        return { short: t('placeWord.unknown'), text: t('place.unknown'), lines: [], next: null };
      case 'repositoryNotFound':
        return { short: t('placeWord.repositoryNotFound'), text: t('place.repositoryNotFound'), lines: [inRepository], next: null };
      case 'notGranted':
        return { short: t('placeWord.notGranted'), text: t('place.notGranted'), lines: [inRepository], next: 'chooseFolder' };
    }
  };
}
