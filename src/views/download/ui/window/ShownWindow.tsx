import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { RotateCcw } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { Button } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { comeForward, STAGE } from '../../lib/play/chapters';
import { createFore, FADES_MS } from '../../lib/play/fore';
import { createGlass } from '../../lib/play/glass';
import { PHONE } from '../../lib/phone/width';
import { COOLER_DARK } from '../../lib/play/lamp';
import { pictureFile, pictureOf } from '../../lib/play/pictures';
import { loadPlaces, pictureLocale, type Measured } from '../../lib/play/places';
import look from '../look.module.css';
import { NARROW } from '../play/use-form';
import styles from './shown-window.module.css';
import { TASK, TERMINAL, WRITES } from './task-pictures';

const TITLE_ID = 'download-shown-title';
/** When each picture of the task comes. */
const COMES_AT_MS = [0, 1300, 2700, 4400] as const;
const REPORT_RISES_MS = 1500;
const RESTS_AT_MS = COMES_AT_MS[3] + REPORT_RISES_MS + 900;
/** Under the report in the window, where a line ends and the next has not begun. */
const BETWEEN_LINES = [50, 108] as const;
/** So much of the window is seen before the task begins. */
const PLAYS_FROM = 0.45;

/**
 * The app's own window under the drawn opening. When it comes into view a task goes on in it, ends,
 * and the agent's report comes forward; it plays once and rests there. Narrower than a desktop's
 * it is the task's own part of the window alone; a phone has `PhoneStory` instead.
 */
export function ShownWindow() {
  const t = useTranslations('download');
  const locale = useLocale();
  const isStill = usePrefersReducedMotion();
  const isNarrow = useMediaQuery(NARROW);
  const isPhone = useMediaQuery(PHONE);
  const stage = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const [run, setRun] = useState(0);
  /** A link to the files jumps over the window, which then stands in its frame and still has its task to play. */
  const [isPassed, setPassed] = useState(false);
  const [isTold, setTold] = useState(false);
  const [isOver, setOver] = useState(false);

  useEffect(() => {
    if (isPhone) return;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      if (entry.boundingClientRect.top < 0) setPassed(true);
      if (entry.intersectionRatio < PLAYS_FROM) return;
      seen.disconnect();
      setRun(1);
    }, { threshold: [0, PLAYS_FROM] });
    seen.observe(stage.current!);
    let isLeft = false;
    void loadPlaces(locale).then((all) => { if (!isLeft) setMeasured(all); });
    return () => {
      isLeft = true;
      seen.disconnect();
    };
  }, [isPhone, locale]);

  useEffect(() => {
    if (!measured || isPhone) return;
    const places = measured[isNarrow ? 'phone' : 'wide'];
    const pictureNamed = (name: string) => pictureOf(name, places, locale);
    const pictures = TASK.map((name) => pictureNamed(`${isNarrow ? 'phone' : 'wide'}-${name}`));
    const report = measured.chapters.report[0]!.part!;
    // The light rests on what was left out.
    const [x, y, width, height] = isNarrow ? measured.chapters.report[0]!.phone.lit![0]! : report.lit!;
    front.current!.style.setProperty('--lit', `${x + width / 2}px ${y + height / 2}px`);
    const glass = createGlass(pane.current!, { dark: COOLER_DARK });
    const fore = createFore(front.current!, pictureNamed);
    glass.resize(places.size);
    const watch = new ResizeObserver(([entry]) => {
      const { width: across, height: down } = entry!.contentRect;
      fore.resize(across, down);
      if (isNarrow) return;
      // It comes to rest between two lines of the window behind it, never on one.
      const { y, scale } = comeForward({ picture: report.picture, box: report.box }, across, down);
      const [, top, , height] = report.box;
      const rests = BETWEEN_LINES.map((under) => ((top + height + under) * across) / STAGE[0] - height * scale);
      front.current!.style.setProperty('--rests', `${Math.max(0, Math.round((rests.find((at) => at >= y) ?? y) - y))}px`);
    });
    watch.observe(front.current!);
    const form = isNarrow ? 'phone' : 'wide';
    const showAtOnce = (index: number) => void glass.show(pictures[index]!, { isClear: isNarrow });
    const goOn = (index: number) => {
      const writes = WRITES[pictureLocale(locale)][form][index - 1];
      void glass.show(pictures[index]!, writes ? { writes: { ...TERMINAL[form], ...writes } } : { fadeMs: FADES_MS, isClear: true, isAfter: true });
    };
    const bringReport = (isAtOnce: boolean) => {
      setTold(true);
      if (isNarrow) return;
      glass.light([{ box: report.box }], isAtOnce);
      void fore.show(report, isAtOnce);
    };
    let waits: (() => void)[] = [];
    if (isStill) {
      showAtOnce(TASK.length - 1);
      bringReport(true);
    } else {
      glass.warm(run > 0 ? pictures : pictures.slice(0, 1));
      showAtOnce(0);
      if (run > 0) {
        waits = [
          ...COMES_AT_MS.slice(1).map((at, index) => holdFor(() => goOn(index + 1), at)),
          holdFor(() => bringReport(false), COMES_AT_MS[3] + REPORT_RISES_MS),
          holdFor(() => setOver(true), RESTS_AT_MS),
        ];
      }
    }
    return () => {
      waits.forEach((cancel) => cancel());
      watch.disconnect();
      fore.remove();
      glass.remove();
    };
  }, [isNarrow, isPhone, isStill, locale, measured, run]);

  const replay = () => {
    setOver(false);
    setTold(false);
    setRun((before) => before + 1);
  };

  const [across, down] = isNarrow ? (measured?.phone.size ?? [358, 448]) : [1488, 800];
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-shown" className={cn(styles.shown, isTold && styles.told)}>
      <h2 id={TITLE_ID} className={look.heading}>
        {t('files.opening.shown.title')}
      </h2>
      <p className={styles.lead}>{t('files.opening.shown.lead')}</p>
      <figure>
        <div
          ref={stage}
          role="img"
          aria-label={t('window.alt')}
          data-testid="download-window"
          data-played={isStill || isOver ? 'over' : run > 0 ? 'plays' : 'waits'}
          data-passed={isPassed || undefined}
          className={styles.stage}
          style={{ '--across': across, '--down': down } as CSSProperties}
        >
          <noscript>
            <img src={pictureFile('report', locale)} width={358} alt="" />
          </noscript>
          <div className={styles.pane}>
            <div ref={pane} className={styles.glass} />
          </div>
          <div ref={front} className={styles.front} />
        </div>
        <figcaption>
          <p>{t('window.legend')}</p>
          <span>
            {isStill ? null : (
              <Button variant="ghost" size="sm" data-testid="download-window-replay" className={cn(!isOver && styles.off)} onClick={replay}>
                <RotateCcw size={ICON_SIZE.sm} aria-hidden />
                {t('files.opening.replay')}
              </Button>
            )}
            <Link to="/$locale/overview/" hash="step-3" className={look.quietLink}>
              {t('window.try')}
            </Link>
          </span>
        </figcaption>
      </figure>
    </section>
  );
}
