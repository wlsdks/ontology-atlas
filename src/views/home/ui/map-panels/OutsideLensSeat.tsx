import { useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { useConceptTitles } from '@/entities/vault-session';
import type { PartPlace } from '@/shared/contract/tickets';
import { titleOfSlug } from '@/shared/lib/tickets/relations/title-of-slug';
import { Surface } from '@/shared/ui';
import { OutsideLens, type LensNote } from '@/widgets/outside-lens';

import type { OutsidePanel } from '../../model/outside/use-outside-lens';
import { standNote } from '../../model/outside/stand-note';

interface OutsideLensSeatProps extends OutsidePanel {
  /** The title of a concept of the map by its id. */
  titleOfNode: (id: string) => string | undefined;
}

/** The list in the concept list's seat, with what the map tells it: the line under the pointer and the discs its ends stand on. */
export function OutsideLensSeat({ sight, titleOfNode, ...panel }: OutsideLensSeatProps) {
  const topFolder = useTranslations('tickets')('topFolder');
  const titles = useConceptTitles();
  const { pointedOnMap, stands } = useSyncExternalStore(sight.subscribe, sight.get);
  const placeName = (place: PartPlace) => (place.kind === 'concept' ? titleOfSlug(titles, place.concept) : place.folder === '' ? topFolder : place.folder);
  const { stand } = panel;
  const note = (): LensNote | null => {
    const found = stand.kind === 'lines' ? standNote(stand.chosen, stands) : null;
    if (found === null || stand.kind !== 'lines') return null;
    if (found.kind === 'why') return found;
    const disc = titleOfNode(found.disc) ?? found.disc;
    return found.kind === 'sameDisc' ? { kind: 'sameDisc', disc } : { kind: 'folded', end: placeName(stand.chosen.line[found.end]), disc };
  };
  return (
    <Surface open motion="overlay" className="pointer-events-none absolute left-[var(--topology-index-inset)] top-[var(--topology-index-top)] z-20">
      <OutsideLens {...panel} note={note()} pointedKey={pointedOnMap} placeName={placeName} onPoint={(key) => sight.set({ pointedInList: key })} />
    </Surface>
  );
}
