import { FEATURES } from '@/features/listed';
import type { MenuChoice, ProjectBoxes, ProjectList, ShownBox } from '@/shared/lib/features/list-seat';
import { FeaturePart } from '@/shared/ui/features/feature-part';

const NONE: ProjectBoxes = { boxes: [], put: () => undefined, told: () => null, draw: () => null, menu: null, option: () => null };
const seated = FEATURES.find(({ list }) => list);

/** The boxes the one feature that sorts projects puts in the list; none without it. */
export const useOwnBoxes: () => ProjectBoxes = seated?.list?.useBoxes ?? (() => NONE);

/** Its boxes as it draws them. Where that fails their projects stand without them, so none is lost from the list. */
export function OwnBoxes({ own, shown, list }: { own: ProjectBoxes; shown: readonly ShownBox[]; list: ProjectList }) {
  if (shown.length === 0) return null;
  return (
    <FeaturePart id={seated?.id ?? 'list'} failed={() => shown.flatMap(({ projects }) => projects.map(({ path }) => list.project(path)))}>
      <Drawn own={own} shown={shown} list={list} />
    </FeaturePart>
  );
}

const Drawn = ({ own, shown, list }: { own: ProjectBoxes; shown: readonly ShownBox[]; list: ProjectList }) => own.draw(shown, list);

export const OwnBoxMenu = ({ menu, box, choose, list }: { menu: NonNullable<ProjectBoxes['menu']>; box: ShownBox; choose: MenuChoice; list: ProjectList }) => menu.ofBox(box, choose, list);
