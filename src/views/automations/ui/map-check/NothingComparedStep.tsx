import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { useMapEvidenceStates, useOntologyInsight } from '@/features/vault-ontology';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

/**
 * What to do after a check that could compare nothing, by its cause: no concept names a code file,
 * and the map's conversation gets a draft that links them; else the documents or the code they name
 * have no commit yet, and Git is where one is made.
 */
export function NothingComparedStep() {
  const t = useTranslations('automations.mapCheck.next');
  const { handle } = useLocalVaultState('handle');
  const { insight } = useOntologyInsight();
  const { availability } = useMapEvidenceStates({ nodes: insight?.nodes, enabled: Boolean(insight) });
  if (availability === 'reading' || availability === 'app-only') return null;
  const step = availability === 'no-paths' ? 'link' : 'commit';
  return (
    <div data-testid="map-check-next" data-next-step={step} className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="min-w-0 flex-1 break-words text-pretty text-body text-[color:var(--color-text-secondary)]">{t(`${step}.body`)}</p>
      <Link
        {...(step === 'link' ? DESTINATION_ADDRESS.map : DESTINATION_ADDRESS.git)}
        onClick={step === 'link' ? () => queueAgentChatIntent(null, t('link.prompt'), (handle && getTauriVaultRootPath(handle)) || null, 'draft') : undefined}
        className={controlClass({ shape: 'chip', size: 'md', tone: 'strong', hoverSurface: 'lift', className: 'flex-none border-[color:var(--color-border-soft)]' })}
      >
        {t(`${step}.action`)}
      </Link>
    </div>
  );
}
