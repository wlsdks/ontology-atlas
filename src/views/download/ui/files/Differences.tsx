import type { ReactNode } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { SitePlatform } from '../../lib/release/release-files';
import { Fold } from '../phone/Fold';
import styles from './differences.module.css';
import { BODY_CLASS } from './text-class';
import { SENTENCE_LINKS } from './way-in-links';

const TITLE_ID = 'download-differs-title';

const NAME = { mac: 'Mac', windows: 'Windows', linux: 'Linux' } as const satisfies Record<SitePlatform, string>;
const SYSTEMS = ['mac', 'windows', 'linux'] as const satisfies readonly SitePlatform[];

const EVERYWHERE = { mac: true, windows: true, linux: true };
const NOT_WINDOWS = { mac: true, windows: false, linux: true };
const MAC_ONLY = { mac: true, windows: false, linux: false };

/** Whether a part of the app works on a system, or the words that say how: first what decides whether to install it there. */
const PARTS = [
  { part: 'tasks', on: { mac: true, windows: 'tasksWindows', linux: true } },
  { part: 'code', on: { mac: true, windows: 'codeWindows', linux: true } },
  { part: 'accounts', on: NOT_WINDOWS },
  { part: 'computer', on: MAC_ONLY },
  { part: 'updates', on: { mac: 'updatesMac', windows: 'updatesWindows', linux: 'updatesLinux' } },
  { part: 'signing', on: { mac: 'signingMac', windows: 'signingWindows', linux: 'signingLinux' } },
] as const;
/** Folded under them. */
const MORE_PARTS = [
  { part: 'screens', on: EVERYWHERE },
  { part: 'cleanup', on: NOT_WINDOWS },
  { part: 'versions', on: NOT_WINDOWS },
  { part: 'conflicts', on: { mac: true, windows: 'codeWindows', linux: true } },
  { part: 'improve', on: MAC_ONLY },
  { part: 'browser', on: MAC_ONLY },
  { part: 'sessions', on: MAC_ONLY },
  { part: 'constellation', on: MAC_ONLY },
  { part: 'menuBar', on: MAC_ONLY },
] as const;
type Part = (typeof PARTS | typeof MORE_PARTS)[number];

/**
 * What works on which system, the few things a table cannot hold, and the devices with no app. The
 * steps above tell how one system's file is installed (`told`); here each other system's note begins
 * with its own.
 */
export function Differences({ told }: { told: SitePlatform | null }) {
  const t = useTranslations('download.files.differs');
  const tNext = useTranslations('download.files.next');
  /** Japanese and Chinese set no space between sentences. */
  const gap = ['ja', 'zh'].includes(useLocale()) ? '' : ' ';
  const install = (platform: SitePlatform) => (platform === told ? null : `${tNext(`${platform}.text`)}${gap}`);
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-differs">
      <Fold titleId={TITLE_ID} title={t('title')}>
        <PartsTable parts={PARTS} testId="download-parts" />
        <details data-testid="download-more-parts" className={styles.more}>
          <summary>
            <ChevronRight size={ICON_SIZE.lg} aria-hidden />
            {t('more')}
          </summary>
          <PartsTable parts={MORE_PARTS} testId="download-parts-more" />
        </details>
        <dl className="mt-12 grid gap-x-12 gap-y-8 md:grid-cols-2">
          <Note name={NAME.mac}>
            {install('mac')}
            {t('mac')}
          </Note>
          {/* SignPath Foundation requires the download page to name it and link the policy. */}
          <Note name={NAME.windows} testId="download-windows-signing">
            {install('windows')}
            {t.rich('windows', SENTENCE_LINKS)}
          </Note>
          <Note name={NAME.linux}>
            {install('linux')}
            {t('linux')}
          </Note>
          <Note name={t('noneTitle')}>{t.rich('none', SENTENCE_LINKS)}</Note>
        </dl>
      </Fold>
    </section>
  );
}

/** A phone lays each row out as a grid, which takes a table's meaning away in some browsers: the roles keep it. */
function PartsTable({ parts, testId }: { parts: readonly Part[]; testId: string }) {
  const t = useTranslations('download.files.differs');
  const tRail = useTranslations('navRail');
  const screens = {
    map: tRail('map'),
    library: tRail('library'),
    tickets: tRail('tickets'),
    git: tRail('git'),
    changes: tRail('changes'),
    workStatus: tRail('workStatus'),
    architecture: tRail('architecture'),
    forYou: tRail('forYou'),
    thisComputer: tRail('thisComputer'),
    atlasHand: tRail('atlasHand'),
    myConstellation: tRail('myConstellation'),
  };
  return (
    <table role="table" aria-labelledby={TITLE_ID} data-testid={testId} className={styles.parts}>
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">
            <span className="sr-only">{t('feature')}</span>
          </th>
          {SYSTEMS.map((system) => (
            <th key={system} role="columnheader" scope="col">
              {NAME[system]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {parts.map(({ part, on }) => (
          <tr key={part} role="row" className={SYSTEMS.some((system) => typeof on[system] === 'string') ? styles.told : undefined}>
            <th role="rowheader" scope="row">
              {t(`rows.${part}`, screens)}
            </th>
            {SYSTEMS.map((system) => {
              const answer = on[system];
              return (
                <td key={system} role="cell" data-system={NAME[system]}>
                  {answer === true || answer === 'tasksWindows' || answer === 'codeWindows' ? (
                    <>
                      <Check size={ICON_SIZE.lg} aria-hidden className={styles.works} />
                      <span className="sr-only">{t('yes')} </span>
                    </>
                  ) : null}
                  {answer === false ? (
                    <>
                      <span aria-hidden>–</span>
                      <span className="sr-only">{t('no')}</span>
                    </>
                  ) : null}
                  {typeof answer === 'string' ? t(answer) : null}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Note({ name, testId, children }: { name: string; testId?: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="min-w-0">
      <dt className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</dt>
      <dd className={cn(BODY_CLASS, 'mt-1')}>{children}</dd>
    </div>
  );
}
