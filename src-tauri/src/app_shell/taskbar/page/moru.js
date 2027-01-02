import { TIMES } from './clip-times.js';
import { Figure, loads, presses, wantsNoMotion } from './figure.js';

/** What he does for each, the cell he stays in, and the one from which he soon is himself again. */
const ACTS = {
  waiting: { clip: 'heads-up', stays: 24, recovers: 30 },
  done: { clip: 'proud', stays: 13, recovers: 20 },
  failed: { clip: 'cut-off', stays: 14, recovers: 21 },
};
/** Of each act: he only stands there yet. */
const STANDS_UNTIL = 3;
/** Climbing out: hands on the edge, then his head over it, which ducks again, and then all of him. */
const HEAD_UP = 6, DUCKS = 12, BEHIND = 14, OUT = 25;
/** Often at first, then seldom, as he may sit there for hours. */
const AGAIN_MS = 9_000, AGAIN_LATER_MS = 45_000, LIVELY_MS = 120_000;

const by = (id) => document.getElementById(id);
const figure = new Figure(by('moru'), 1);
const came = Date.now();
let told, stands = false, goes = false, again;

function says() {
  by('name').textContent = told.name;
  by('what').textContent = told.what;
  by('opens').textContent = told.opens;
  by('leaves').textContent = told.leaves;
  by('moru').setAttribute('aria-label', told.spoken);
  by('card').classList.toggle('stands', stands && told.hasCard);
}

const standsIn = (clip) => TIMES[clip].length - 2;

/** From the face of his act back to his own. `false` where he was given something else to do meanwhile. */
async function isHimself(from = 0) {
  const { clip, cell } = figure.now;
  if (clip === 'peeks' || cell <= STANDS_UNTIL || cell >= standsIn(clip)) return true;
  return figure.plays(clip, Math.max(cell + 1, from), standsIn(clip));
}

async function acts() {
  const { clip, stays } = ACTS[told.pose];
  clearTimeout(again);
  await loads([clip]);
  if (goes || !(await isHimself()) || !(await figure.plays(clip, 1, stays)) || wantsNoMotion()) return;
  again = setTimeout(acts, Date.now() - came < LIVELY_MS ? AGAIN_MS : AGAIN_LATER_MS);
}

async function comes() {
  await loads(['peeks', ACTS[told.pose].clip]);
  if (goes || !(await figure.plays('peeks', 0, OUT))) return;
  stands = true;
  says();
  await acts();
}

window.takes = (now) => {
  const isNew = !told, hasOther = told && told.pose !== now.pose;
  told = now;
  says();
  if (isNew) comes();
  else if (hasOther && stands) acts();
};

/** Back behind the taskbar from wherever he is. Atlas takes the window away `LEAVES` later (`drawn.rs`). */
window.leaves = async () => {
  goes = true;
  stands = false;
  clearTimeout(again);
  by('card').classList.remove('stands');
  const { clip, cell } = figure.now;
  if (!clip) return;
  let isGone;
  if (clip !== 'peeks') isGone = (await isHimself(ACTS[told.pose].recovers)) && (await figure.plays('peeks', OUT, BEHIND));
  else if (cell < HEAD_UP) isGone = await figure.plays('peeks', cell, 0);
  else isGone = await figure.plays('peeks', cell < BEHIND ? Math.max(cell, DUCKS) : cell, BEHIND);
  if (isGone) figure.shows('peeks', BEHIND);
};

by('opens').addEventListener('click', () => presses('open'));
by('moru').addEventListener('click', () => presses('open'));
by('leaves').addEventListener('click', () => presses('leave'));
document.documentElement.addEventListener('pointerenter', () => presses('over'));
document.documentElement.addEventListener('pointerleave', () => presses('away'));
document.addEventListener('contextmenu', (event) => event.preventDefault());

/** Atlas may have told it before this script ran. */
if (window.told) window.takes(window.told);
