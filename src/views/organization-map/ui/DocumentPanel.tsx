import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { OverviewAnswer, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { CloseButton, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { BasisStrokeSample } from './MapKey';
import { TypeGlyphSvg } from './TypeGlyphSvg';

/** The newest ruling among an answer's claims, or `null` when nothing ruled it out. */
function ruledOutOn(answer: OverviewAnswer): string | null {
  let newest: string | null = null;
  for (const claim of answer.claims) if (claim.ruledOut && (!newest || claim.ruledOut > newest)) newest = claim.ruledOut;
  return newest;
}

/**
 * The pressed document at the map's right inset: its type, title and summary, each relation with
 * its answers and the claims behind them (basis as the map draws it, date, quote), where a ruling
 * set one aside, and one link to the document in Organization. Read-only: rulings are made there.
 */
export function DocumentPanel({ document, onClose }: { document: OverviewDocument; onClose: () => void }) {
  const t = useTranslations('organization');
  const relationWords = t.raw('relations') as Record<string, string>;
  return (
    <aside
      data-testid="organization-map-panel"
      aria-label={document.title}
      className="absolute bottom-4 right-4 top-4 flex w-[min(24rem,calc(100%-2rem))] flex-col overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-dock-side)]"
    >
      <header className="flex items-start gap-3 border-b border-[color:var(--color-divider)] px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
            <TypeGlyphSvg type={document.type} size={12} />
            {t(`types.${document.type}`)}
          </span>
          <h2 data-testid="organization-map-panel-title" className="text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {document.title}
          </h2>
        </div>
        <CloseButton label={t('map.close')} onClick={onClose} data-testid="organization-map-panel-close" />
      </header>
      <div className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3">
        {document.summary ? <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{document.summary}</p> : null}
        {document.relations.map((relation) => (
          <section key={relation.says} className="flex flex-col gap-2">
            <h3 className="text-label leading-label text-[color:var(--color-text-tertiary)]">{relationWords[relation.says] ?? relation.says.replace(/_/g, ' ')}</h3>
            <ul className="flex flex-col gap-3">
              {relation.answers.map((answer, index) => {
                const ruledOut = ruledOutOn(answer);
                return (
                  <li key={`${answer.answer}-${index}`} data-standing={answer.standing} className={cn('flex flex-col gap-1.5', !answer.standing && 'opacity-60')}>
                    <span className="text-body leading-body text-[color:var(--color-text-primary)]">{answer.answer}</span>
                    {ruledOut ? <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('ruledOut', { date: ruledOut })}</span> : null}
                    <ul className="flex flex-col gap-1.5">
                      {answer.claims.map((claim, claimIndex) => (
                        <li key={claimIndex} data-basis={claim.basis} className="flex flex-col gap-0.5">
                          <span className="flex items-center gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
                            <BasisStrokeSample basis={claim.basis} />
                            {claim.basis === 'written' ? t('map.onPaper') : t(claim.basis)}
                            <span className="tabular-nums">{claim.when}</span>
                          </span>
                          <q className="break-words text-label leading-label text-[color:var(--color-text-secondary)]">{claim.quote}</q>
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <footer className="border-t border-[color:var(--color-divider)] px-4 py-3">
        <Link
          to="/$locale/organization/"
          search={{ view: 'list' }}
          data-testid="organization-map-open-in-organization"
          className={controlClass({ shape: 'link', size: 'md', tone: 'accent' })}
        >
          {t('map.openInOrganization')}
        </Link>
      </footer>
    </aside>
  );
}
