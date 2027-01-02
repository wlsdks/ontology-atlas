import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { DAY_STEPS, toldIn, type Answer, type DayMoment, type DayStep } from '../../lib/phone/day';
import { PhoneWindow } from './PhoneWindow';
import styles from './phone-day.module.css';

/** Long enough to read what the press did before the page goes on. */
const READ_ANSWER_MS = 1100;
/** A step begins once its first words have come this far up from the screen's foot. */
const BEGINS_AT = '0px 0px -15% 0px';

/**
 * The first part of the Overview on a phone: what Atlas is, and one window of the app that stays while
 * the page moves. Five steps of one day pass under it, and each changes what the window shows; a press in
 * the window does what it does in the app and leads on to the next.
 */
export function PhoneDay() {
  const t = useTranslations('overview.phone');
  const isStill = usePrefersReducedMotion();
  const section = useRef<HTMLElement>(null);
  const [moment, setMoment] = useState<DayMoment>('start');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const goesOn = useRef<(() => void) | null>(null);

  useEffect(() => {
    const steps = [...section.current!.querySelectorAll<HTMLElement>('[data-moment]')];
    let last = 'start';
    const began = new IntersectionObserver(
      ([entry]) => {
        const line = entry!.rootBounds!.bottom;
        const at = steps.findLast((step) => step.getBoundingClientRect().top < line)?.dataset.moment ?? 'start';
        if (at === last) return;
        last = at;
        // A finger that went on by itself is not pulled along, and a question come back to is asked again.
        goesOn.current?.();
        setAnswer(null);
        setMoment(at as DayMoment);
      },
      { rootMargin: BEGINS_AT },
    );
    for (const step of steps) began.observe(step);
    return () => {
      began.disconnect();
      goesOn.current?.();
    };
  }, []);

  const goTo = (step: DayStep) => {
    const words = section.current!.querySelector<HTMLElement>(`[data-moment='${step}']`)!;
    words.scrollIntoView({ behavior: isStill ? 'auto' : 'smooth', block: 'start' });
    // Whoever listens hears the step that was asked for; what they pressed is gone with the last one.
    words.querySelector('h2')!.focus({ preventScroll: true });
  };
  const give = (given: Answer) => {
    setAnswer(given);
    goesOn.current = holdFor(() => goTo('check'), READ_ANSWER_MS);
  };

  const goWhereAddressPoints = useEffectEvent(() => {
    const told = toldIn(location.hash.slice(1));
    // Of no size on a wider page, which has sections of these names.
    if (!told || section.current!.offsetHeight === 0) return;
    if (told === 'rest') document.getElementById('rest')?.scrollIntoView();
    else section.current!.querySelector(`[data-moment='${told}']`)!.scrollIntoView();
  });
  useEffect(() => {
    goWhereAddressPoints();
    const follow = () => goWhereAddressPoints();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  return (
    <section ref={section} aria-labelledby="overview-phone-claim" data-testid="overview-phone" className={styles.day}>
      <div className={styles.claim}>
        {/* The document's own h1 stands over the wide window; only one of the two is ever shown. */}
        <p role="heading" aria-level={1} id="overview-phone-claim">
          {t('claim')}
        </p>
        <p>{t('what')}</p>
      </div>
      <div className={styles.stays}>
        <PhoneWindow moment={moment} answer={answer} onStart={() => goTo('handOff')} onAnswer={give} />
        <nav aria-label={t('jump')} className={styles.steps}>
          {DAY_STEPS.map((step) => (
            <button key={step} type="button" data-name={t(`steps.${step}.name`)} aria-current={step === moment ? 'step' : undefined} onClick={() => goTo(step)}>
              {t(`steps.${step}.name`)}
            </button>
          ))}
        </nav>
      </div>
      {DAY_STEPS.map((step) => (
        <div key={step} data-moment={step} className={styles.step}>
          <div>
            <h2 tabIndex={-1}>{t(`steps.${step}.says`)}</h2>
            <p>{t(`steps.${step}.more`)}</p>
          </div>
        </div>
      ))}
    </section>
  );
}
