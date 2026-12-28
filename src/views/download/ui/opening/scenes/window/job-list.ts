import { mix } from '../../../../lib/scene/easing';
import type { SceneText } from '../../../../lib/scene/scene';
import { element, say } from '../element';
import { lineIcon } from '../line-icon';
import { added, removed } from './drawing';
import { EDITS, linesAfter, PHONE_COMMAND, STOCK_COMMAND, TEST_COMMAND } from './example';
import { doingAt, type Moment } from './timeline';
import styles from './window.module.css';

const NEW_JOB_HEIGHT = 44;
const JOB_HEIGHT = 56;
const PLUS = 'M8 3.5v9M3.5 8h9';
const CHECK = 'M3.5 8.5l3 3 6-7';

/** The list of jobs beside the conversation: the new one takes its place above two that are running. */
export function jobList(text: SceneText) {
  const selection = element('div', styles.selection);
  const newJob = element('div', styles.newJob, lineIcon([PLUS], { grid: 16, width: 1.5 }), text('newJob'));

  const running = element('span', styles.dot);
  const check = lineIcon([CHECK], { grid: 16, width: 1.7 });
  const doing = element('span', undefined);
  const total = linesAfter(EDITS.length);
  const lines = element('span', undefined, added(total.added), removed(total.removed));
  const job = element('div', styles.job, running, check, element('span', styles.openJobName, text('job')), element('span', styles.jobState, doing, lines));

  const others = [
    { name: text('jobStock'), command: STOCK_COMMAND },
    { name: text('jobPhone'), command: PHONE_COMMAND },
  ].map(({ name, command }, index) => {
    const row = element(
      'div',
      styles.job,
      element('span', styles.dot),
      element('span', styles.jobName, name),
      element('span', `${styles.jobState} ${styles.code}`, command),
    );
    row.style.top = `${NEW_JOB_HEIGHT + JOB_HEIGHT * (index + 1)}px`;
    return row;
  });
  job.style.top = `${NEW_JOB_HEIGHT}px`;

  const root = element('div', styles.jobs, selection, newJob, job, ...others);
  return {
    root,
    draw(moment: Moment) {
      const { rest, listed, jobShown, finished } = moment;
      root.style.opacity = rest.toFixed(3);
      selection.style.transform = `translateY(${(NEW_JOB_HEIGHT * listed).toFixed(1)}px) scaleY(${mix(1, JOB_HEIGHT / NEW_JOB_HEIGHT, listed).toFixed(3)})`;
      for (const row of others) row.style.transform = `translateY(${(-JOB_HEIGHT * (1 - listed)).toFixed(1)}px)`;
      job.style.opacity = jobShown.toFixed(3);
      running.style.opacity = finished ? '0' : '1';
      check.style.opacity = finished ? '1' : '0';
      lines.style.opacity = finished ? '1' : '0';
      const now = doingAt(moment);
      doing.className = now.kind === 'finished' ? '' : styles.code!;
      say(doing, now.kind === 'finished' ? `${text('left')} 1` : now.kind === 'tests' ? TEST_COMMAND : now.path);
    },
  };
}
