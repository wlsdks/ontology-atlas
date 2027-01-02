import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { countOf, rowsAt, type Answer, type DayMoment, type DayRow, type DayTask } from '../../lib/phone/day';
import { windowWords, type WindowWords } from '../../lib/phone/window-words';
import { PHONE_SLOTS, PHONE_WIDTH } from '../../lib/play/chapters';
import { pictureFile } from '../../lib/play/pictures';
import styles from './phone-window.module.css';

/** What a working task's agent does just now. */
const DOES: Readonly<Record<DayTask, string>> = {
  ship: 'pnpm test',
  refund: 'node scripts/send-mail.mjs',
  search: 'pnpm test src/orders',
  stock: 'rg -n stock src',
  photos: 'Read src/reviews.mjs',
};

export interface PhoneWindowProps {
  moment: DayMoment;
  answer: Answer | null;
  onStart: () => void;
  onAnswer: (answer: Answer) => void;
}

/**
 * The app's Work screen at a phone's width, in real letters: the list of tasks, and over its lower half
 * what the step is about. It is drawn here rather than pictured, since a picture of a computer's window
 * cannot be read on a phone. Nothing in it runs but the page.
 */
export function PhoneWindow({ moment, answer, onStart, onAnswer }: PhoneWindowProps) {
  const t = useTranslations('overview.phone');
  const locale = useLocale();
  const { lang, words } = windowWords(locale);
  const rows = rowsAt(moment, answer);
  const waits = countOf(rows, 'asks');
  const { list, panes, whole } = useWholeRows(moment);
  const { part: window, isInView } = useInView();

  const pane = (of: DayMoment, children: ReactNode, look?: string) => (
    <div data-pane={of} className={cn(styles.pane, look, of === moment && styles.open)}>
      {children}
    </div>
  );

  return (
    <div ref={window} role="group" aria-label={t('window')} data-testid="overview-phone-window" data-at={moment} data-window-motion={isInView ? 'running' : undefined} className={styles.window}>
      <div className={styles.bar}>
        <span aria-hidden className={styles.lights}>
          <i />
          <i />
          <i />
        </span>
        <b lang={lang}>{words.work}</b>
        <span>{t('example', { name: 'shop' })}</span>
        <span lang={lang} className={styles.counts}>
          <em hidden={waits === 0}>{`${words.waits} ${waits}`}</em>
          <span>{`${words.works} ${countOf(rows, 'works')}`}</span>
        </span>
      </div>
      <div ref={list} lang={lang} className={styles.body}>
        <ul className={styles.list}>
          {TASKS_IN_PLACE.map((task) => {
            const index = rows.findIndex((row) => row.task === task);
            return <Row key={task} task={task} row={rows[index]} index={Math.max(0, index)} isWhole={index < whole} words={words} />;
          })}
        </ul>
        <div ref={panes}>
          {pane(
            'start',
            <div className={styles.composer}>
              <p>
                {words.asked[0]} <br />
                {words.asked[1]}
              </p>
              <div className={styles.foot}>
                <span>{words.startsWith}</span>
                <button type="button" data-testid="overview-phone-start" className={styles.press} onClick={onStart}>
                  {words.start}
                </button>
              </div>
            </div>,
          )}
          {pane('handOff', <Terminal comment={words.comment} />, styles.terminal)}
          {pane('answer', <Question words={words} answer={answer} onAnswer={onAnswer} />)}
          {pane('check', <Report words={words} />)}
          {pane(
            'overlap',
            <>
              <h3 className={styles.title}>
                <svg aria-hidden width={20} height={14} viewBox="0 0 20 14" fill="none" stroke="currentColor" strokeWidth={1.7}>
                  <circle cx={7} cy={7} r={5.6} />
                  <circle cx={13} cy={7} r={5.6} />
                </svg>
                {words.overlap}
              </h3>
              <p className={styles.other}>{words.tasks.search}</p>
              <div className={styles.map}>
                <img src={pictureFile('part-map', locale)} width={PHONE_WIDTH} height={PHONE_SLOTS.overlap} alt="" loading="lazy" decoding="async" />
              </div>
            </>,
            styles.onMap,
          )}
          {pane('merge', <Merge words={words} />)}
        </div>
      </div>
    </div>
  );
}

function useInView() {
  const part = useRef<HTMLDivElement>(null);
  const [isInView, setInView] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver((entries) => setInView(entries.at(-1)!.isIntersecting));
    seen.observe(part.current!);
    return () => seen.disconnect();
  }, []);
  return { part, isInView };
}

/** One order in the document for good, so that a row that moves is the same row. */
const TASKS_IN_PLACE: readonly DayTask[] = ['ship', 'refund', 'search', 'stock', 'photos'];

/**
 * How many rows stand whole above what the step is about: one that would be cut through is not shown.
 * Every pane is measured when the window's size is, so a step that begins asks the page for no layout.
 */
function useWholeRows(moment: DayMoment) {
  const list = useRef<HTMLDivElement>(null);
  const panes = useRef<HTMLDivElement>(null);
  const [wholeAt, setWholeAt] = useState<Readonly<Record<string, number>>>({});
  useLayoutEffect(() => {
    const measure = () => {
      const rowHeight = list.current!.querySelector('li')!.offsetHeight;
      if (rowHeight === 0) return;
      const room = list.current!.clientHeight - ROWS_BEGIN;
      const all = [...panes.current!.querySelectorAll<HTMLElement>('[data-pane]')];
      setWholeAt(Object.fromEntries(all.map((pane) => [pane.dataset.pane!, Math.floor((room - pane.offsetHeight) / rowHeight)])));
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(list.current!);
    return () => sizes.disconnect();
  }, []);
  return { list, panes, whole: wholeAt[moment] ?? TASKS_IN_PLACE.length };
}
/** As `.list` begins in `phone-window.module.css`. */
const ROWS_BEGIN = 6;

/** Every sign of a state is always there and the style shows one: a part that comes or goes has the whole page's style worked out again. */
function Row({ task, row, index, isWhole, words }: { task: DayTask; row: DayRow | undefined; index: number; isWhole: boolean; words: WindowWords }) {
  const is = row?.is ?? 'works';
  return (
    <li data-is={is} className={cn(styles.row, row?.isLit && styles.lit, (!row || !isWhole) && styles.away)} style={{ '--index': index } as CSSProperties}>
      <span aria-hidden className={styles.mark}>
        <span>?</span>
        <svg width={9} height={9} viewBox="0 0 9 9" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M1.4 4.8 3.6 7 7.6 2.2" />
        </svg>
      </span>
      <b>{words.tasks[task]}</b>
      <span className={styles.since}>{words.since}</span>
      <small className={is === 'works' ? styles.code : undefined}>{is === 'asks' ? words.command : is === 'done' ? (task === 'ship' ? words.reported : words.done) : DOES[task]}</small>
    </li>
  );
}

function Terminal({ comment }: { comment: string }) {
  return (
    <>
      <p>
        <i />
        Read(src/total.mjs)
      </p>
      <p>
        <i />
        Update(src/total.mjs)
      </p>
      <p className={styles.taken}>{'7 - const shipping = paid >='}</p>
      <p className={styles.added}>{`7 + // ${comment}`}</p>
      <p className={styles.added}>{'8 + const shipping = subtotal >='}</p>
      <p className={styles.busy}>· Working…</p>
    </>
  );
}

function Question({ words, answer, onAnswer }: { words: WindowWords; answer: Answer | null; onAnswer: (answer: Answer) => void }) {
  return (
    <>
      <h3 className={styles.title}>
        <span aria-hidden className={styles.asks}>
          ?
        </span>
        {words.command}
      </h3>
      <p className={styles.command}>
        node scripts/send-mail.mjs refund <br />
        &nbsp;&nbsp;--to test@shop.example
      </p>
      <p className={styles.why}>{words.why}</p>
      <div className={styles.answers}>
        {answer ? (
          <p role="status">{words[answer]}</p>
        ) : (
          <>
            <button type="button" data-testid="overview-phone-allow" className={styles.press} onClick={() => onAnswer('allowed')}>
              {words.allow}
            </button>
            <button type="button" className={cn(styles.press, styles.second)} onClick={() => onAnswer('denied')}>
              {words.deny}
            </button>
          </>
        )}
      </div>
    </>
  );
}

function Report({ words }: { words: WindowWords }) {
  return (
    <>
      <h3 className={styles.title}>
        {words.answered} <span>{words.report}</span>
      </h3>
      <h4>{`${words.leftOut} 1`}</h4>
      <p>
        <mark>{words.leftOutIs}</mark>
      </p>
      <p>
        {words.leftOutMore} <code>history.mjs</code>
      </p>
      <h4>{`${words.notChecked} 1`}</h4>
      <p>{words.notCheckedIs}</p>
    </>
  );
}

/** The branch joins `main` when the person presses, and leaves it again when they undo that. */
function Merge({ words }: { words: WindowWords }) {
  const [isMerged, setMerged] = useState(false);
  return (
    <div data-merged={isMerged || undefined} className={styles.merge}>
      <svg aria-hidden width={60} height={176} viewBox="0 0 60 176" fill="none" strokeWidth={3.5} strokeLinecap="round">
        <path d="M12 18V166" className={styles.trunk} strokeDasharray="0 8" />
        <path d="M12 12C12 38 44 34 44 62" className={styles.branch} />
        <path d="M44 78C44 112 12 104 12 128" pathLength={1} className={cn(styles.branch, styles.joins)} />
        <circle cx={12} cy={10} r={7} className={styles.trunk} />
        <circle cx={44} cy={70} r={7} className={styles.branch} />
        <circle cx={12} cy={134} r={8} className={styles.joint} />
      </svg>
      <div>
        <h3 className={styles.title} role="status">
          {isMerged ? words.merged : words.clean}
        </h3>
        <p className={styles.comesIn}>
          <b>{words.branch}</b>
          {words.brings}
        </p>
        <p>
          <b>main</b> {words.here}
        </p>
        <button type="button" data-testid="overview-phone-merge" className={cn(styles.press, isMerged && styles.second)} onClick={() => setMerged(!isMerged)}>
          {isMerged ? words.undo : words.merge}
        </button>
      </div>
    </div>
  );
}
