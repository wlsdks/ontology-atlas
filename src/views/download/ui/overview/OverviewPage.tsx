import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { oldestSystem } from '../../lib/release/release-facts';
import { filesFor, RELEASE_FILES, type ReleaseFiles } from '../../lib/release/release-files';
import { noFileReason, useVisitorDesktopPlatform, visitorCardPlatform } from '../../lib/release/visitor-platform';
import { OwnFile } from '../files/OwnFile';
import { SiteFooter } from '../SiteFooter';
import { LastSection } from './LastSection';
import styles from './overview.module.css';
import { SceneSection } from './SceneSection';
import { CLAIM_CLASS, HEADING_CLASS, LEAD_CLASS, SENTENCE_LINK_CLASS, useSentenceGap } from './text-class';
import { TilesSection } from './TilesSection';

/** What an agent can be given today, each beside the agents that take it. */
const TODAY = ['tasks', 'chat', 'map'] as const;

const titleId = (part: string) => `overview-${part}-title`;

/** A part's headline and its line, and above them when in the work it happens. */
function Told({ part, head, lead, when }: { part: string; head: ReactNode; lead: string; when?: string }) {
  return (
    <>
      {when ? <p className="mb-3 text-title leading-title text-[color:var(--color-text-tertiary)]">{when}</p> : null}
      <h2 id={titleId(part)} className={HEADING_CLASS}>
        {head}
      </h2>
      <p className={`mt-4 ${LEAD_CLASS}`}>{lead}</p>
    </>
  );
}

/**
 * Serves /overview: one story told on the page's middle, four tasks handed over at once and what
 * becomes of them, each part a moving scene under its own headline; then nine small ones for every
 * day, what leaves the computer, and the file once more. Every word stands in the prerendered HTML;
 * the scenes are fetched as the visitor comes to them.
 */
export function OverviewPage({ release = RELEASE_FILES }: { release?: ReleaseFiles }) {
  const t = useTranslations('overview.sections');
  const gap = useSentenceGap();
  const tFiles = useTranslations('download.files');
  const visitor = useVisitorDesktopPlatform();
  const thisComputer = visitorCardPlatform(visitor);
  const noFile = noFileReason(visitor);
  const file = thisComputer && filesFor(release, thisComputer).length > 0 ? thisComputer : null;
  const download = { release, thisComputer, noFile } as const;

  return (
    <div className={`${styles.page} relative flex min-h-full w-full flex-col`}>
      <GatewayNav overPicture />
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <SceneSection
          name="start"
          titleId={titleId('start')}
          className={styles.first}
          head={
            <>
              <p className={styles.eye}>{t('start.eye')}</p>
              <h1 id={titleId('start')} className={CLAIM_CLASS}>
                <span className="block">{t('start.head1')}</span> <span className="block">{t('start.head2')}</span>
              </h1>
              <p className={`${styles.lead} ${LEAD_CLASS}`}>{t('start.lead')}</p>
              <OwnFile {...download} testId="overview-hero" needsId={file === 'windows' ? 'overview-hero-needs' : undefined} />
              {file === 'windows' ? (
                <p id="overview-hero-needs" data-testid="overview-hero-needs" className={`${styles.needs} break-keep text-body leading-body text-[color:var(--color-text-tertiary)] [text-wrap:balance]`}>
                  {tFiles('needs.windows', { min: oldestSystem('windows') })}
                </p>
              ) : null}
              <dl data-testid="overview-today" className={styles.today}>
                {TODAY.map((what) => (
                  <div key={what}>
                    <dt>{t(`start.today.${what}`)}</dt>
                    <dd>{t(`start.today.${what}With`)}</dd>
                  </div>
                ))}
              </dl>
            </>
          }
          caption={t('start.caption')}
        />
        <SceneSection id="wait" name="wait" titleId={titleId('wait')} head={<Told part="wait" head={t('wait.head')} lead={t('wait.lead')} />} caption={t('wait.caption')} tip={t('wait.tip')} />
        <SceneSection id="again" name="again" titleId={titleId('again')} head={<Told part="again" head={t('again.head')} lead={t('again.lead')} />} caption={t('again.caption')} />
        <SceneSection id="overlap" name="overlap" titleId={titleId('overlap')} head={<Told part="overlap" head={t('overlap.head')} lead={t('overlap.lead')} />} />
        <SceneSection
          id="map"
          name="map"
          titleId={titleId('map')}
          className={styles.map}
          head={<Told part="map" head={t('map.head')} lead={t('map.lead')} />}
          caption={t('map.caption')}
          tip={t('map.tip')}
        />
        <SceneSection
          id="review"
          name="review"
          titleId={titleId('review')}
          head={<Told part="review" head={t('review.head')} lead={t('review.lead')} when={t('review.when')} />}
          caption={t('review.caption')}
        />
        <SceneSection
          id="teach"
          name="teach"
          titleId={titleId('teach')}
          className={styles.apart}
          head={<Told part="teach" head={t('teach.head')} lead={t('teach.lead')} />}
          caption={
            <>
              {t('teach.caption')}
              {gap}
              <Link to="/$locale/guide/$segment/" params={{ segment: 'organization-folder' }} data-testid="overview-teach-guide" className={SENTENCE_LINK_CLASS}>
                {t('teach.link')}
              </Link>
            </>
          }
        />
        <TilesSection />
        <LastSection {...download} file={file} />
        <SiteFooter />
      </main>
    </div>
  );
}
