import type { AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';
import type { SceneText } from '../../../../lib/scene/scene';
import { element } from '../element';
import { atlasIcon } from './drawing';
import { REPOSITORY } from './example';
import type { Moment } from './timeline';
import styles from './window.module.css';

/** The window's title bar: the repository, the screen that is open and, once it runs, the job. */
export function titleBar(text: SceneText) {
  const lights = element('span', styles.lights, element('span', undefined), element('span', undefined), element('span', undefined));
  const place = element('span', styles.place, `${REPOSITORY} /`, element('b', undefined, text('work')));
  const job = element('b', styles.barJob, text('job'));
  return {
    root: element('div', styles.bar, lights, place, job),
    draw({ rest, reportPanel }: Moment) {
      place.style.opacity = rest.toFixed(3);
      job.style.opacity = (reportPanel * rest).toFixed(3);
    },
  };
}

/** The app's rail. Its entries lead nowhere here, so it is a drawing and says nothing to a screen reader. */
export function rail(text: SceneText) {
  const entry = (icon: AtlasIconName, label: string, isOpen = false) =>
    element('div', isOpen ? `${styles.railEntry} ${styles.railEntryOpen}` : styles.railEntry, element('span', undefined, atlasIcon(icon)), label);
  const gap = () => element('span', styles.railGap);
  const root = element(
    'div',
    styles.rail,
    entry('map', text('map')),
    entry('harness', text('harness')),
    entry('wiki', text('wiki')),
    gap(),
    entry('forYou', text('turn')),
    entry('workshop', text('work'), true),
    entry('merged', text('review')),
    entry('git', 'Git'),
    gap(),
    entry('agents', text('agents')),
  );
  root.setAttribute('aria-hidden', 'true');
  return {
    root,
    draw({ rest }: Moment) {
      root.style.opacity = rest.toFixed(3);
    },
  };
}
