import { Figure, loads, presses, wantsNoMotion } from './figure.js';

/** What he does for each, and the cell he stays in. */
const ACTS = { waiting: ['heads-up', 24], done: ['proud', 13], failed: ['cut-off', 14] };
const PEEKS_LAST = 25, PEEKS_BEHIND = 14;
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
  by('card').hidden = !(stands && told.hasCard);
}

async function acts() {
  const [clip, last] = ACTS[told.pose];
  clearTimeout(again);
  if (!(await figure.plays(clip, 1, last)) || goes || wantsNoMotion()) return;
  again = setTimeout(acts, Date.now() - came < LIVELY_MS ? AGAIN_MS : AGAIN_LATER_MS);
}

async function comes() {
  await loads(['peeks', ACTS[told.pose][0]]);
  if (!(await figure.plays('peeks', 0, PEEKS_LAST))) return;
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

/** Back behind the taskbar the way he came. */
window.leaves = () => {
  goes = true;
  stands = false;
  clearTimeout(again);
  by('card').hidden = true;
  figure.plays('peeks', PEEKS_LAST, PEEKS_BEHIND);
};

by('opens').addEventListener('click', () => presses('open'));
by('moru').addEventListener('click', () => presses('open'));
by('leaves').addEventListener('click', () => presses('leave'));
document.documentElement.addEventListener('pointerenter', () => presses('over'));
document.documentElement.addEventListener('pointerleave', () => presses('away'));
document.addEventListener('contextmenu', (event) => event.preventDefault());

/** Atlas may have told it before this script ran. */
if (window.told) window.takes(window.told);
