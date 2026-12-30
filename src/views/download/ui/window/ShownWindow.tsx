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
import { COOLER_DARK } from '../../lib/play/lamp';
import { pictureFile, pictureOf } from '../../lib/play/pictures';
import { loadPlaces, type Measured } from '../../lib/play/places';
import look from '../look.module.css';
import { NARROW } from '../play/use-form';
import styles from './shown-window.module.css';

const TITLE_ID = 'download-shown-title';
/** The task as the app shows it, from its first line to its end, and when each picture comes. */
const TASK = ['begins', 'searches', 'edits', 'report'] as const;
const COMES_AT_MS = [0, 900, 2300, 4300] as const;
const REPORT_RISES_MS = 700;
const RESTS_AT_MS = COMES_AT_MS[3] + REPORT_RISES_MS + 900;
/** Under the report in the window, where a line ends and the next has not begun. */
const BETWEEN_LINES = [50, 108] as const;
/** So much of the window is seen before the task begins. */
const PLAYS_FROM = 0.45;

/**
 * The app's own window under the drawn opening. When it comes into view a task goes on in it, ends,
 * and the agent's report comes forward; it plays once and rests there. A phone sees the task's own
 * part of the window alone.
 */
export function ShownWindow() {
  const t = useTranslations('download');
  const locale = useLocale();
  const isStill = usePrefersReducedMotion();
  const isNarrow = useMediaQuery(NARROW);
  const stage = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const [run, setRun] = useState(0);
  const [isOver, setOver] = useState(false);

  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry || entry.intersectionRatio < PLAYS_FROM) return;
      seen.disconnect();
      setRun(1);
    }, { threshold: PLAYS_FROM });
    seen.observe(stage.current!);
    let isLeft = false;
    void loadPlaces(locale).then((all) => { if (!isLeft) setMeasured(all); });
    return () => {
      isLeft = true;
      seen.disconnect();
    };
  }, [locale]);

  useEffect(() => {
    if (!measured) return;
    const places = measured[isNarrow ? 'phone' : 'wide'];
    const pictureNamed = (name: string) => pictureOf(name, places, locale);
    const pictures = TASK.map((name) => pictureNamed(`${isNarrow ? 'phone' : 'wide'}-${name}`));
    const report = measured.chapters.report[0]!.part!;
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
      front.current!.style.translate = `0 ${Math.max(0, Math.round((rests.find((at) => at >= y) ?? y) - y))}px`;
    });
    watch.observe(front.current!);
    const show = (index: number, isAtOnce: boolean) => void glass.show(pictures[index]!, { fadeMs: isAtOnce ? 0 : FADES_MS, isClear: isNarrow });
    const bringReport = (isAtOnce: boolean) => {
      if (isNarrow) return;
      glass.light([{ box: report.box }], isAtOnce);
      void fore.show({ picture: report.picture, box: report.box }, isAtOnce);
    };
    let waits: (() => void)[] = [];
    if (isStill) {
      show(TASK.length - 1, true);
      bringReport(true);
    } else {
      glass.warm(run > 0 ? pictures : pictures.slice(0, 1));
      show(0, true);
      if (run > 0) {
        waits = [
          ...COMES_AT_MS.slice(1).map((at, index) => holdFor(() => show(index + 1, false), at)),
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
  }, [isNarrow, isStill, locale, measured, run]);

  const replay = () => {
    setOver(false);
    setRun((before) => before + 1);
  };

  const [across, down] = isNarrow ? (measured?.phone.size ?? [358, 448]) : [1488, 800];
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-shown" className={styles.shown}>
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
