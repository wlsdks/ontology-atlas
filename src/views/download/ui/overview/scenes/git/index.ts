import { between, easeInOut, smooth } from '../../../../lib/scene/easing';
import type { MountScene } from '../../../../lib/scene/scene';
import { element, say } from '../../../opening/scenes/element';
import { icons } from '../shared/icons';
import { code, linesAdded, linesRemoved } from '../shared/pieces';
import shared from '../shared/shared.module.css';
import { changedFiles, EARLIER, type ChangedFile, type ChangedLine } from './changes';
import styles from './git.module.css';

const TOTAL_MS = 3000;
const COMMIT_MS = 700;
/** When the version file is left out, and when the reader goes on to the next file. */
const LEFT_OUT = 0.9;
const READS_ON = 1.8;
const LEFT_OUT_FILE = 'package.json';
/** The height of a row of the left column. */
const ROW = 44;

const box = () => element('i', styles.box, element('i', undefined, icons.yes()));

const counts = ({ added, removed }: ChangedFile) => element('span', styles.counts, linesAdded(added), ...(removed ? [linesRemoved(removed)] : []));

function lineOf({ number, sign, words }: ChangedLine) {
  const kind = sign === '+' ? styles.added : sign === '-' ? styles.gone : '';
  const content = words.map((word, at) => (at % 2 ? element('mark', undefined, word) : word));
  return element('p', `${styles.line} ${kind}`, element('span', undefined, number === null ? '' : String(number)), element('span', undefined, sign === '-' ? '−' : sign), element('span', undefined, ...content));
}

/**
 * The Git screen of the app: every changed file starts ticked, one that belongs to another commit is
 * left out, and the commit waits for the visitor. Its ticks and its button are real.
 */
export const mount: MountScene = (stage, { text }) => {
  const picked = new Map<number, boolean>();
  let time = 0;
  /** How far the commit the visitor pressed has come, 0..1. */
  let done = 0;

  const files = changedFiles(text).map((file, at) => {
    const boxes = [box(), box()] as const;
    const row = element('button', styles.file, boxes[0], code(file.name), element('span', styles.beside, file.isNew ? text('newFile') : file.folder), counts(file));
    row.type = 'button';
    row.setAttribute('role', 'checkbox');
    row.addEventListener('click', () => {
      if (!rests() || (done > 0 && row.style.visibility === 'hidden')) return;
      picked.set(at, row.getAttribute('aria-checked') !== 'true');
      draw();
    });
    const heading = element('p', styles.fileHead, boxes[1], code(file.name), element('span', styles.beside, file.folder), counts(file));
    const lines = element('div', styles.lines, heading, ...file.lines.map(lineOf));
    return { file, row, boxes, lines };
  });

  const subject = element('p', styles.subject);
  const commit = element('button', styles.commit);
  commit.type = 'button';
  const alsoPush = element('span', styles.alsoPush, element('i', styles.box), text('commitAndPush'));
  const leftOut = element('span', undefined);
  const list = element('div', undefined, ...files.map(({ row }) => row));
  const commitRow = (of: string, when: string, ...more: string[]) => element('p', [styles.past, ...more].join(' '), element('span', undefined, of), element('span', undefined, when));
  const fresh = commitRow(text('subject'), text('justNow'), styles.fresh!);
  const history = element('div', styles.history, fresh, ...EARLIER.map((key) => commitRow(text(key), text(`${key}When`))));
  const left = element(
    'div',
    styles.left,
    subject,
    element('div', styles.press, commit, alsoPush),
    element('p', styles.heading, element('b', undefined, text('uncommitted')), leftOut),
    list,
    element('p', `${styles.heading} ${styles.later}`, element('b', undefined, text('history'))),
    history,
  );

  const unpushed = element('span', undefined);
  // What the head's three buttons do needs a repository, so here they are drawn and not pressed.
  const remote = element('span', styles.remote, ...['fetch', 'pull', 'push'].map((key) => element('span', undefined, text(key))));
  const head = element('div', styles.head, element('b', undefined, 'online-store'), code('main'), unpushed, remote);
  const scrolled = element('div', styles.scrolled, ...files.map(({ lines }) => lines));
  const right = element('div', styles.right, scrolled);
  right.setAttribute('aria-hidden', 'true');
  const root = element('div', `${shared.root} ${styles.root}`, head, element('div', styles.columns, left, right));
  stage.append(root);
  stage.setAttribute('role', 'group');
  stage.setAttribute('aria-label', text('alt'));

  const rests = () => time >= TOTAL_MS && (done === 0 || done === 1);

  let measuredFor = 0;
  let second = 0;
  /** Where the second file begins, read once for a width. */
  function readsFrom(): number {
    // Its place is not there to read once it has been committed.
    if (done > 0.5) return second;
    if (measuredFor !== root.offsetWidth) {
      measuredFor = root.offsetWidth;
      second = files[1]!.lines.offsetTop;
    }
    return second;
  }

  function draw() {
    const t = time / 1000;
    const beganAt = readsFrom();
    const shares = files.map(({ file }, at) => {
      const own = picked.get(at);
      if (own !== undefined) return Number(own);
      return file.name === LEFT_OUT_FILE ? 1 - smooth(between(t, LEFT_OUT, LEFT_OUT + 0.2)) : 1;
    });
    const ticked = shares.filter((share) => share > 0.5).length;
    const go = easeInOut(done);
    const committed = done > 0.5;
    const reads = easeInOut(between(t, READS_ON, READS_ON + 0.7));

    files.forEach(({ row, boxes, lines }, at) => {
      const share = shares[at]!;
      for (const one of boxes) (one.firstElementChild as HTMLElement).style.opacity = share.toFixed(3);
      row.setAttribute('aria-checked', String(share > 0.5));
      row.classList.toggle(styles.off!, share <= 0.5);
      row.classList.toggle(styles.reading!, done === 0 && at === (reads > 0.5 ? 1 : 0));
      const gone = taken.has(at) ? go : 0;
      row.style.height = `${(ROW * (1 - gone)).toFixed(1)}px`;
      row.style.opacity = (1 - Math.min(1, gone * 1.6)).toFixed(3);
      row.style.visibility = gone >= 1 ? 'hidden' : '';
      lines.style.display = committed && taken.has(at) ? 'none' : '';
    });
    scrolled.style.transform = `translateY(${(committed ? 0 : -beganAt * reads).toFixed(1)}px)`;
    // The lines cross over in the dark between: the committed files leave, the one left out stays.
    scrolled.style.opacity = (done > 0 ? Math.abs(1 - 2 * go) : 1).toFixed(3);

    const still = done > 0 ? files.filter((_, at) => !taken.has(at) && shares[at]! > 0.5).length : ticked;
    say(commit, text('commit', { count: still }));
    // Pressed, it keeps its act: the page reads it after this to move the focus on.
    if (rests() && ticked > 0) commit.dataset.act = 'commit';
    else if (done === 0) delete commit.dataset.act;
    commit.disabled = done > 0 || ticked === 0;
    say(subject, text(committed ? 'subjectNeeded' : 'subject'));
    subject.classList.toggle(styles.empty!, committed);
    say(leftOut, done === 0 && ticked < files.length ? text('leftOut', { count: files.length - ticked }) : '');
    say(unpushed, text('unpushed', { count: committed ? 2 : 1 }));
    fresh.style.height = `${(ROW * go).toFixed(1)}px`;
    fresh.style.opacity = smooth(between(done, 0.4, 1)).toFixed(3);
    fresh.style.visibility = done > 0 ? '' : 'hidden';
  }

  /** The files that went into the commit, kept so a later tick changes nothing that is done. */
  let taken: ReadonlySet<number> = new Set();

  return {
    total: TOTAL_MS,
    ignoresPointer: true,
    draw(ms) {
      if (ms < TOTAL_MS || done > 0) picked.clear();
      time = ms;
      done = 0;
      taken = new Set();
      draw();
    },
    acts: {
      commit: {
        total: COMMIT_MS,
        draw(ms) {
          if (done === 0 || ms === 0) taken = new Set(files.flatMap(({ file }, at) => ((picked.get(at) ?? file.name !== LEFT_OUT_FILE) ? [at] : [])));
          time = TOTAL_MS;
          done = Math.max(0.001, ms / COMMIT_MS);
          draw();
        },
      },
    },
  };
};
