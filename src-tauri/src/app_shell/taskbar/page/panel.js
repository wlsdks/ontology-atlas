import { Figure, loads, presses } from './figure.js';

const ACTS = { waiting: ['heads-up', 24], asleep: ['nod-off', 16], working: ['proud', 0] };

const by = (id) => document.getElementById(id);
const figure = new Figure(by('moru'), 0.5);
let pose;

function row({ id, mark, name, what, age }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'row';
  const dot = document.createElement('i'), words = document.createElement('span'), time = document.createElement('time');
  dot.className = `mark ${mark}`;
  words.append(Object.assign(document.createElement('b'), { textContent: name }), Object.assign(document.createElement('small'), { textContent: what }));
  time.textContent = age;
  button.append(dot, words, time);
  button.addEventListener('click', () => presses(`task?id=${encodeURIComponent(id)}`));
  return button;
}

window.takes = async (now) => {
  by('title').textContent = now.title;
  by('line').textContent = now.line;
  const top = by('top');
  top.hidden = !now.top;
  if (now.top) {
    top.textContent = now.top[1];
    top.onclick = () => presses(`task?id=${encodeURIComponent(now.top[0])}`);
  }
  const focused = [...by('rows').children].indexOf(document.activeElement);
  by('rows').replaceChildren(...now.rows.map(row));
  by('rows').children[focused]?.focus();
  by('opens').textContent = now.opens;
  by('quits').textContent = now.quits;
  if (pose === now.pose) return;
  pose = now.pose;
  const [clip, last] = ACTS[pose];
  await loads([clip]);
  await figure.plays(clip, 0, last);
};

/** Atlas takes the window away right after. */
window.leaves = () => document.documentElement.classList.add('goes');

by('opens').addEventListener('click', () => presses('atlas'));
by('quits').addEventListener('click', () => presses('quit'));
document.addEventListener('keydown', (event) => event.key === 'Escape' && presses('close'));
document.addEventListener('contextmenu', (event) => event.preventDefault());

/** Atlas may have told it before this script ran. */
if (window.told) window.takes(window.told);
