import type { MountScene } from '../../../../lib/scene/scene';
import { element } from '../element';
import { conversation } from './conversation';
import { rail, titleBar } from './frame';
import { jobList } from './job-list';
import { newJob } from './new-job';
import { report } from './report';
import { momentAt, TOTAL_MS } from './timeline';
import styles from './window.module.css';

const BAR_HEIGHT = 44;
/** Under this the window drops its writing box and the labels of its rail. */
const SHORT_WINDOW = 430;

/**
 * The app's window as live page text. A job is typed, done and reported; then everything holds its
 * breath, and the one thing that was left out comes forward and lights what stands near it.
 */
export const mount: MountScene = (stage, { text, textBottom }) => {
  const bar = titleBar(text);
  const sideRail = rail(text);
  const jobs = jobList(text);
  const talk = conversation(text);
  const told = report(text);
  const form = newJob(text, talk.message);

  const screen = element('div', styles.screen, jobs.root, talk.root, told.root, form.root, form.sentence);
  const appWindow = element('div', styles.window, bar.root, sideRail.root, screen);
  appWindow.setAttribute('role', 'group');
  appWindow.setAttribute('aria-label', text('alt'));
  const leak = element('div', styles.leak);
  const root = element('div', styles.root, leak, appWindow);
  stage.append(root);

  let laidWidth = -1;
  let laidHeight = -1;

  /** Everything that depends on the stage's size, worked out again only when that changes. */
  function layOut() {
    const { width: stageWidth, height: stageHeight } = stage.getBoundingClientRect();
    if (stageWidth === laidWidth && stageHeight === laidHeight) return;
    laidWidth = stageWidth;
    laidHeight = stageHeight;
    root.style.setProperty('--window-text-bottom', `${textBottom()}px`);
    const { width, height } = appWindow.getBoundingClientRect();
    const isShort = height < SHORT_WINDOW;
    root.classList.toggle(styles.short!, isShort);
    told.layOut({ width, room: height - BAR_HEIGHT, isShort });
    form.layOut(screen);
  }

  const parts = [bar, sideRail, jobs, talk, told, form];
  return {
    total: TOTAL_MS,
    ignoresPointer: true,
    draw(ms) {
      layOut();
      const moment = momentAt(ms);
      for (const part of parts) part.draw(moment);
      // The light of what was left out falls beyond the window's edge.
      appWindow.style.overflow = moment.forward > 0 ? 'visible' : 'hidden';
      leak.style.opacity = moment.lit.toFixed(3);
    },
  };
};
