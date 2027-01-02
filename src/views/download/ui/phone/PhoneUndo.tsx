import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import type { Box } from '../../lib/play/moments';
import { screenOf, type PhonePicture } from '../../lib/phone/screens';
import styles from './phone-parts.module.css';

/** What an agent changed; the question before it goes back; gone back; the question before it returns. */
type Moment = 'changed' | 'asked' | 'back' | 'again';
type Press = 'back' | 'cancel' | 'bring';
/** Which buttons of a picture a finger can press, what each says and where it leads. */
const PRESSES: Readonly<Record<Moment, { on: PhonePicture; presses: readonly { place: string; says: Press; to: Moment }[] }>> = {
  changed: { on: 'git-changed', presses: [{ place: 'back', says: 'back', to: 'asked' }] },
  asked: { on: 'git-asked', presses: [{ place: 'go', says: 'back', to: 'back' }, { place: 'cancel', says: 'cancel', to: 'changed' }] },
  back: { on: 'git-said', presses: [{ place: 'bring', says: 'bring', to: 'again' }] },
  again: { on: 'git-again', presses: [{ place: 'go', says: 'bring', to: 'changed' }, { place: 'cancel', says: 'cancel', to: 'back' }] },
};
const AIR = 8;

const boxStyle = ([x, y, width, height]: Box) => ({ '--from-left': x, '--from-top': y, '--w': width, '--h': height }) as CSSProperties;

/** The app's own screen of what an agent changed, which a finger takes back and brings back as in the app. */
export function PhoneUndo() {
  const t = useTranslations('overview.phone.parts.git');
  const locale = useLocale();
  const [moment, setMoment] = useState<Moment>('changed');
  const wasPressed = useRef(false);
  const first = useRef<HTMLButtonElement>(null);
  const page = screenOf('git-changed', locale);
  const height = Math.max(page.size[1], ...(['git-asked', 'git-again'] as const).map((name) => screenOf(name, locale).size[1] + 2 * AIR));
  const atFoot = (name: PhonePicture): Box => {
    const [width, tall] = screenOf(name, locale).size;
    return [0, height - tall - AIR, width, tall];
  };
  const whole: Box = [0, 0, ...page.size];
  const { on, presses } = PRESSES[moment];
  const [left, top] = on === 'git-changed' ? whole : atFoot(on);

  // Whoever presses with a key goes on from the button that stands there next.
  useEffect(() => {
    if (wasPressed.current) first.current?.focus({ preventScroll: true });
  }, [moment]);
  const goTo = (to: Moment) => {
    wasPressed.current = true;
    setMoment(to);
  };
  const layer = (name: PhonePicture, box: Box, isShown: boolean, look = '') => (
    <img src={screenOf(name, locale).file} alt="" width={box[2]} height={box[3]} loading="lazy" decoding="async" data-shown={isShown || undefined} className={`${styles.layer} ${look}`} style={boxStyle(box)} />
  );
  const isBack = moment === 'back' || moment === 'again';
  const isAsked = moment === 'asked' || moment === 'again';

  return (
    <div className={styles.undo}>
      <div role="group" aria-label={t('example')} data-testid="overview-phone-undo" data-moment={moment} className={styles.screen} style={{ '--height': height, background: page.ground } as CSSProperties}>
        {layer('git-changed', whole, true)}
        {layer('git-back', whole, isBack)}
        {layer('git-said', atFoot('git-said'), moment === 'back', styles.sheet)}
        <span aria-hidden data-shown={isAsked || undefined} className={styles.veil} />
        {layer('git-asked', atFoot('git-asked'), moment === 'asked', styles.sheet)}
        {layer('git-again', atFoot('git-again'), moment === 'again', styles.sheet)}
        {presses.map(({ place, says, to }, index) => {
          const [x, y, wide, high] = screenOf(on, locale).presses[place]!;
          return <button key={`${moment}-${place}`} ref={index === 0 ? first : undefined} type="button" data-press={place} aria-label={t(`press.${says}`)} className={styles.press} style={boxStyle([left + x, top + y, wide, high])} onClick={() => goTo(to)} />;
        })}
      </div>
      <p aria-live="polite" className={styles.hint}>{t(`hint.${moment}`)}</p>
    </div>
  );
}
