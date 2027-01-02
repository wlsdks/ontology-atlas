import { useEffect, useId, useImperativeHandle, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { holdFor, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { createGlass, type Arrival, type Glass } from '../../lib/play/glass';
import { COMES, GOES } from '../../lib/play/light';
import type { Box, Carried, Form, Moment, Place, Places } from '../../lib/play/moments';
import { isSamePicture, pictureFile, pictureOf, placeAt, px, type Picture } from '../../lib/play/pictures';
import { loadPlaces } from '../../lib/play/places';
import { comesAfter, isVisitorsTurn, pictureName, picturesAhead, play, PLATE, pressToldOf, START, STEPS, stepOf, toldOf, type Happened, type Played, type Step } from '../../lib/play/story';
import look from '../look.module.css';
import { Headline } from './Headline';
import { Needle } from './Needle';
import styles from './play.module.css';
import { useCarry } from './use-carry';
import { PHONE } from '../../lib/phone/width';
import { LOW, NARROW, useForm } from './use-form';

const SIZES: Readonly<Record<Form, readonly [number, number]>> = { wide: [1488, 800], low: [1488, 680], phone: [358, 448] };
/** `#step-3` opens the third step. */
const STEP_LINK = /^#step-([1-6])$/;
const NO_PICTURE = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
/** The needle is back after a branch was let go. */
const RETURNS_MS = 200;

export interface PlayerHandle {
  startOver: (isByKey: boolean) => void;
}

/**
 * One window of the app that the visitor plays by hand. Each moment is a picture of the real app with
 * a real button over the thing to press there; a press shows what the app does next and says why it
 * matters. Nothing runs here but the page: no folder, no agent, no server.
 */
export function Player({ download, ref }: { download: ReactNode; ref?: Ref<PlayerHandle> }) {
  const t = useTranslations('overview.story');
  const locale = useLocale();
  const form = useForm();
  const isStill = usePrefersReducedMotion();
  const titleId = useId();
  const [played, setPlayed] = useState<Played>(START);
  const [measured, setMeasured] = useState<Readonly<Record<Form, Places>> | null>(null);
  const places = measured?.[form] ?? null;
  const { at } = played;
  const box = places?.moments[at].press;

  const section = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLPictureElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const plate = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLButtonElement>(null);
  const flash = useRef<HTMLSpanElement>(null);
  const needle = useRef<HTMLSpanElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  const glass = useRef<Glass | null>(null);
  const waits = useRef<CancelDelay[]>([]);
  const isByKey = useRef(false);

  const perform = (happened: Happened) => {
    waits.current.forEach((cancel) => cancel());
    const next = play(played, happened);
    setPlayed(next);
    waits.current = comesAfter(next.at).map(({ moment, afterMs }) =>
      holdFor(() => setPlayed((now) => play(now, { kind: 'by-itself', moment })), isStill ? afterMs * 0.6 : afterMs),
    );
  };
  const carry = useCarry({ places, isOpen: at === 'branches', frame, plate, onDropped: () => perform({ kind: 'press' }), onMissed: () => { waits.current.push(holdFor(() => nudge(needle.current, isStill), RETURNS_MS)); } });
  const jump = (step: Step) => {
    carry.putDown();
    perform({ kind: 'jump', step });
  };
  const press = () => {
    // The button is at the next place in the next frame, so what blinks is not the button.
    if (!isStill && box && flash.current) {
      Object.assign(flash.current.style, standsAt(box));
      flash.current.animate([{ opacity: 0.2 }, { opacity: 0 }], { duration: 260 });
    }
    if (at === 'branches' && !isStill) carry.carryByItself();
    else perform({ kind: 'press' });
  };
  const warm = () => { if (places) glass.current?.warm(picturesAhead(form, at).map((name) => pictureOf(name, places, locale))); };

  useImperativeHandle(ref, () => ({
    startOver: (byKey) => {
      isByKey.current = byKey;
      jump('handOff');
      section.current?.scrollIntoView({ behavior: isStill ? 'auto' : 'smooth' });
      if (byKey) target.current?.focus({ preventScroll: true });
    },
  }));

  useEffect(() => {
    let isLeft = false;
    void loadPlaces(locale).then((all) => {
      if (isLeft) return;
      setMeasured(all);
      const [, number] = STEP_LINK.exec(location.hash) ?? [];
      if (number) setPlayed((now) => play(now, { kind: 'jump', step: STEPS[Number(number) - 1]! }));
    });
    return () => { isLeft = true; };
  }, [locale]);

  useEffect(() => {
    const made = createGlass(host.current!, { first: first.current! });
    glass.current = made;
    return () => {
      waits.current.forEach((cancel) => cancel());
      made.remove();
    };
  }, []);

  useShown({ glass, places, form, locale, played, shows: carry.carried, lit: litOf(places, at, carry.carried !== null), isStill });

  // The pictures of the next presses, once this one has settled.
  const latestWarm = useLatestRef(warm);
  useEffect(() => (played === START ? undefined : holdFor(() => latestWarm.current(), 700)), [played, form, latestWarm]);

  // A phone takes the button away while the app goes on; whoever plays by key keeps their place.
  useEffect(() => {
    if (isByKey.current && [null, document.body].includes(document.activeElement as HTMLElement | null)) (at === 'end' ? again : target).current?.focus({ preventScroll: true });
  }, [at]);

  // The app sends the reply with Enter, so the page does too, wherever nothing else has the key.
  useEffect(() => {
    if (at !== 'report') return;
    const send = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || document.activeElement !== document.body) return;
      event.preventDefault();
      isByKey.current = true;
      target.current?.click();
    };
    addEventListener('keydown', send);
    return () => removeEventListener('keydown', send);
  }, [at]);

  const told = toldOf(at);
  const { of: said, isJump } = played.headline;
  const lines = [isJump ? t(`moments.${said as 'waits'}.jump1`) : t(`moments.${said}.head1`), isJump ? t(`moments.${said as 'waits'}.jump2`) : t(`moments.${said}.head2`)] as const;
  const now = form === 'phone' && told === 'report' ? t('moments.report.nowOnPhone') : t(`moments.${told}.now`);
  const named = pressToldOf(at);
  const step = stepOf(at);

  return (
    <section ref={section} aria-labelledby={titleId} data-testid="overview-start" data-at={at} className={styles.player}>
      <div aria-hidden className={cn(look.room, (at === 'map' || at === 'payments') && look.lowRoom)} />
      <Headline id={titleId} lines={lines} />
      <div className={styles.now}>
        {at === 'end' ? null : <Needle />}
        <p data-testid="overview-now">{now}</p>
        {at === 'end' ? (
          <button ref={again} type="button" className={styles.again} onClick={() => jump('handOff')}>
            {t('again')}
          </button>
        ) : null}
      </div>
      <div className={styles.download}>{download}</div>
      <div
        ref={frame}
        role="group"
        aria-label={t('window')}
        data-testid="overview-window"
        className={styles.window}
        onPointerEnter={warm}
        onTouchStart={warm}
        onFocus={warm}
        onClick={() => { if (!carry.isBusy()) nudge(needle.current, isStill); }}
      >
        <picture ref={first} className={styles.first}>
          {/* A phone has another page; its own picture would be fetched for nothing. */}
          <source media={PHONE} srcSet={NO_PICTURE} />
          <source media={NARROW} srcSet={pictureFile('phone-start', locale)} width={358} height={448} />
          <source media={LOW} srcSet={pictureFile('low-start', locale)} width={1488} height={680} />
          <img src={pictureFile('wide-start', locale)} width={1488} height={800} alt="" draggable={false} fetchPriority="high" />
        </picture>
        <div ref={host} className={styles.glass} style={{ '--across': SIZES[form][0] } as CSSProperties} />
        <div className={styles.over} style={{ '--across': SIZES[form][0] } as CSSProperties}>
          <div ref={plate} hidden={!carry.carried} className={styles.plate} style={places ? sizeOf(places.carry.plate) : undefined}>
            {carry.carried ? <img src={pictureFile(PLATE, locale)} alt="" draggable={false} /> : null}
          </div>
          <span ref={flash} aria-hidden data-testid="overview-flash" className={styles.flash} />
          {box && named !== 'end' ? (
            <button
              ref={target}
              type="button"
              data-testid="overview-press"
              aria-label={t(`moments.${named as Exclude<typeof named, 'end' | 'begins' | 'allowed'>}.press`)}
              className={cn(styles.target, at === 'branches' && styles.mayLift)}
              style={standsAt(box)}
              onPointerDown={(event) => {
                isByKey.current = false;
                carry.onPointerDown(event);
              }}
              onContextMenu={(event) => event.preventDefault()}
              onClick={(event: MouseEvent) => {
                event.stopPropagation();
                if (carry.isBusy()) return;
                isByKey.current ||= event.detail === 0;
                press();
              }}
            />
          ) : null}
          {places ? <Pointer ref={needle} place={places.moments[at]} isOff={!isVisitorsTurn(at) || carry.carried !== null} isLate={at === 'payments'} /> : null}
        </div>
      </div>
      <p className="sr-only" aria-live="polite" data-testid="overview-said">
        {played === START ? '' : played.by === 'by-itself' ? now : `${lines.join(' ')} ${now}`}
      </p>
      <div className={styles.foot}>
        <nav aria-label={t('jump')} className={styles.steps}>
          {STEPS.map((each, index) => (
            <span key={each} className={cn(styles.step, index < step && styles.walked)}>
              <button type="button" aria-current={index === step ? 'step' : undefined} onClick={() => jump(each)}>
                {t(`steps.${each}`)}
              </button>
            </span>
          ))}
        </nav>
        <p className={styles.note}>{t('note')}</p>
      </div>
    </section>
  );
}

const sizeOf = ([width, height]: readonly [number, number]): CSSProperties => ({ width: px(width), height: px(height) });
const standsAt = ([x, y, width, height]: Box): CSSProperties => ({ ...sizeOf([width, height]), transform: placeAt(x, y) });
const litOf = (places: Places | null, at: Moment, isCarried: boolean) => (!places ? [] : isCarried && places.moments.branches.lit.length > 0 ? [{ box: places.carry.row }, { box: places.carry.drop }] : places.moments[at].lit);

/** The needle rests on what to press, and stays away while there is nothing to press. */
function Pointer({ ref, place: { press, point }, isOff, isLate }: { ref: Ref<HTMLSpanElement>; place: Place; isOff: boolean; isLate: boolean }) {
  // Where it was last, so that it fades out where it stood.
  const [stands, setStands] = useState<readonly [number, number]>([0, 0]);
  const corner = (box: Box): readonly [number, number] => [box[0] + box[2], box[1] + box[3]];
  const wanted = press && !isOff ? (point ?? corner(press)) : stands;
  if (wanted[0] !== stands[0] || wanted[1] !== stands[1]) setStands(wanted);
  return (
    <span className={cn(styles.pointer, (isOff || !press) && styles.off, isLate && styles.late)} style={{ transform: placeAt(wanted[0], wanted[1]) }}>
      <span ref={ref}>
        <Needle />
      </span>
    </span>
  );
}

/** A press beside the right place changes nothing; the needle taps the place once. */
function nudge(needle: HTMLSpanElement | null, isStill: boolean) {
  if (!needle || needle.getAnimations().length > 0) return;
  if (isStill) needle.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 300 });
  else needle.animate([{ transform: 'none' }, { transform: 'translate(9px, 9px)', easing: GOES }, { transform: 'translate(-2px, -2px)' }, { transform: 'none' }], { duration: 420, easing: COMES });
}

interface Shown {
  glass: { readonly current: Glass | null };
  places: Places | null;
  form: Form;
  locale: string;
  played: Played;
  shows: Carried | null;
  lit: Place['lit'];
  isStill: boolean;
}

/** Hands the glass the picture and the light of the moment, and how the one takes the place of the last. */
function useShown({ glass, places, form, locale, played, shows, lit, isStill }: Shown) {
  const before = useRef<{ at: Moment; form: Form; shows: Carried | null; picture: Picture | null }>({ at: 'start', form, shows, picture: null });
  useEffect(() => glass.current?.resize(SIZES[form]), [glass, form]);
  useEffect(() => {
    // The page came with the first picture, in every form, in an element of its own.
    if (!places || played === START) return;
    const was = before.current;
    const { at, by } = played;
    const picture = pictureOf(pictureName(form, shows ?? at), places, locale);
    before.current = { at, form, shows, picture };
    const isAtOnce = isStill || was.form !== form || shows !== null || (was.shows !== null && was.at === at);
    if (was.picture && isSamePicture(was.picture, picture)) return;
    const arrival: Arrival = {};
    if (!isAtOnce) {
      arrival.fadeMs = by === 'by-itself' && !isVisitorsTurn(at) ? 120 : 240;
      arrival.isClear = form === 'phone';
      const from = places.moments.map.point;
      if (at === 'payments' && was.at === 'map' && from) arrival.opensFrom = [from[0] / SIZES[form][0], from[1] / SIZES[form][1]];
      if (by !== 'jump' && places.listGround) arrival.rows = { before: places.moments[was.at].rows, after: places.moments[at].rows, ground: places.listGround };
    }
    void glass.current?.show(picture, arrival);
  }, [glass, places, form, locale, played, shows, isStill]);
  // The list of lit places is made anew at each render, so it is compared by what it holds.
  const drawn = JSON.stringify(lit);
  const litForm = useRef(form);
  useEffect(() => {
    glass.current?.light(JSON.parse(drawn) as Place['lit'], isStill || litForm.current !== form);
    litForm.current = form;
  }, [glass, drawn, form, isStill]);
}
