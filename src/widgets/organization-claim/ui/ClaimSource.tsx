import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { cn } from '@/shared/lib/cn';
import { useSourceName } from '@/shared/lib/organization/use-source-name';
import type { OverviewClaim } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { controlClass } from '@/shared/ui';

import { SourceQuoteDialog } from './SourceQuoteDialog';

/** The open dialog with the folder it reads from; mounted only while open, so a closed line reads no vault. */
function OpenSourceQuote({ source, quote, onClose }: { source: string; quote: string; onClose: () => void }) {
  const vault = useLocalVaultState('handle');
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  return <SourceQuoteDialog open onClose={onClose} rootPath={rootPath} source={source} quote={quote} />;
}

/** The file a claim was read in; a press opens it at the quote. It says when the quote could not be checked. */
export function ClaimSource({ claim, look = 'link', className }: {
  claim: OverviewClaim;
  /** `quiet` stands beside words that are read first. */
  look?: 'link' | 'quiet';
  className?: string;
}) {
  const t = useTranslations('organization');
  const source = useSourceName()(claim.source);
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid="organization-claim-source"
        title={claim.source}
        aria-haspopup="dialog"
        onClick={() => setIsOpen(true)}
        className={cn(
          controlClass({ shape: 'link', size: 'md', tone: look === 'link' ? 'accent' : 'default', hoverInk: look === 'link' ? 'none' : 'strong' }),
          source.file && 'font-mono',
          look === 'quiet' && 'touch-hit-expand min-h-0 text-left wrap-anywhere',
          className,
        )}
      >
        {source.name}
      </button>
      {claim.quoteChecked ? null : (
        <span data-testid="organization-claim-unchecked" className="text-[color:var(--color-status-warning)]">{t('quoteUnchecked')}</span>
      )}
      {isOpen ? <OpenSourceQuote source={claim.source} quote={claim.quote} onClose={() => setIsOpen(false)} /> : null}
    </>
  );
}
