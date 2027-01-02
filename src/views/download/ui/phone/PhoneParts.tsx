import { useFormatter, useLocale, useTranslations } from 'use-intl';
import { addressOf, IN_REST, PARTS, type PartId } from '../../lib/phone/part-names';
import { pictureOfPart, type PartPicture } from '../../lib/phone/part-pictures';
import { screenOf } from '../../lib/phone/screens';
import { pictureFile } from '../../lib/play/pictures';
import { PhoneUndo } from './PhoneUndo';
import styles from './phone-parts.module.css';

const isInRest = (part: PartId): part is keyof typeof IN_REST => Object.hasOwn(IN_REST, part);
const ONLY_ON = ['harness', 'review', 'computer', 'menuBar'] as const;
type OnlyOnSome = (typeof ONLY_ON)[number];
const isOnlyOnSome = (part: PartId): part is OnlyOnSome => (ONLY_ON as readonly PartId[]).includes(part);
/** These say no moment to turn to them: what they show is always there. */
const ALWAYS_THERE = ['computer', 'menuBar'] as const;
type AlwaysThere = (typeof ALWAYS_THERE)[number];
const isAlwaysThere = (part: PartId): part is AlwaysThere => (ALWAYS_THERE as readonly PartId[]).includes(part);

/** What has a line and no section, on a phone as on a wide page. */
const ONLY_BY_NAME = ['atlasHand', 'myConstellation', 'moru', 'browser'] as const;

/** After the five steps of a phone's Overview: each feature by itself, what it is for and when to turn to it, over a list that leads to each. */
export function PhoneParts() {
  const t = useTranslations('overview.phone.parts');
  const tPhone = useTranslations('overview.phone');
  const tRest = useTranslations('overview.rest');
  const format = useFormatter();
  const nameOf = (part: PartId) => (isInRest(part) ? tRest(`${IN_REST[part]}.name`) : t(`${part}.name`));
  return (
    <div data-testid="overview-phone-parts" className={styles.parts}>
      <nav aria-labelledby="overview-parts-title" className={styles.index}>
        <h2 id="overview-parts-title">{t('title')}</h2>
        <ul>
          {PARTS.map((part) => (
            <li key={part}>
              <a href={`#${addressOf(part)}`}>
                <b>{nameOf(part)}</b>
                <span>{t(`${part}.gist`)}</span>
              </a>
            </li>
          ))}
          <li>
            <a href="#rest">
              <b>{t('others')}</b>
              <span>{format.list([tPhone('accounts.name'), ...ONLY_BY_NAME.map((id) => tRest(`${id}.name`))], { type: 'conjunction' })}</span>
            </a>
          </li>
        </ul>
      </nav>
      {PARTS.map((part) => (
        <section key={part} id={addressOf(part)} data-part={part} aria-labelledby={`${addressOf(part)}-title`}>
          <h2 id={`${addressOf(part)}-title`}>
            <b>{nameOf(part)}</b>
            {isOnlyOnSome(part) ? <small>{tRest(`${IN_REST[part]}.only`)}</small> : null}
            <span>{t(`${part}.says`)}</span>
          </h2>
          <p>{t(`${part}.what`)}</p>
          {part === 'git' ? <GitScreens /> : <Shown part={part} />}
          {part === 'git' || isAlwaysThere(part) ? null : <p>{t(`${part}.when`)}</p>}
        </section>
      ))}
    </div>
  );
}

const Picture = ({ file, width, height, alt }: PartPicture & { alt: string }) => <img src={file} width={width} height={height} alt={alt} loading="lazy" decoding="async" />;

function Shown({ part }: { part: Exclude<PartId, 'git'> }) {
  const t = useTranslations('overview.phone.parts');
  return <Picture {...pictureOfPart(part, useLocale())} alt={t(`${part}.alt`)} />;
}

/** The part with the most to it: an undo by hand, what it can be asked for at once, and Git as people use it every day. */
function GitScreens() {
  const t = useTranslations('overview.phone.parts.git');
  const locale = useLocale();
  const { file, size } = screenOf('git-list', locale);
  return (
    <>
      <PhoneUndo />
      <p>{t('by')}</p>
      <Picture file={file} width={size[0]} height={size[1]} alt={t('listAlt')} />
      <h3>{t('daily')}</h3>
      <p>{t('dailyWhat')}</p>
      <Picture file={pictureFile('phone-branches', locale)} width={358} height={448} alt={t('branchesAlt')} />
    </>
  );
}
