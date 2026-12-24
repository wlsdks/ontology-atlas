import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { HistoryCutNote, useMapEvidenceStates, useOntologyInsight } from '@/features/vault-ontology';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { cn } from '@/shared/lib/cn';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

const NOTE = 'min-w-0 break-words text-pretty text-body text-[color:var(--color-text-secondary)]';

/** Why a check left concepts out, where the history that would date them is not on this computer. */
export function LeftOutByHistory() {
  const { insight } = useOntologyInsight();
  const { cutShort } = useMapEvidenceStates({ nodes: insight?.nodes, enabled: Boolean(insight) });
  return cutShort.length > 0 ? <HistoryCutNote sources={cutShort} className={NOTE} /> : null;
}

/**
 * What to do after a check that could compare nothing, by its cause as the folder stands now: no
 * concept names a code file, and the map's conversation gets a draft that links them; the history
 * that would date them is not on this computer; else the documents or the code they name have no
 * commit yet, and Git is where one is made. Nothing once a concept can be compared.
 */
export function NothingComparedStep() {
  const t = useTranslations('automations.mapCheck.next');
  const { handle } = useLocalVaultState('handle');
  const { insight } = useOntologyInsight();
  const { availability, states, stalePaths, cutShort } = useMapEvidenceStates({ nodes: insight?.nodes, enabled: Boolean(insight) });
  if (availability === 'reading' || availability === 'app-only') return null;
  if (cutShort.length > 0) return <HistoryCutNote sources={cutShort} className={NOTE} />;
  // A file that is gone is told of without any commit.
  if ([...states.keys()].some((id) => !stalePaths.get(id)?.gone)) return null;
  const step = availability === 'no-paths' ? 'link' : 'commit';
  return (
    <div data-testid="map-check-next" data-next-step={step} className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className={cn(NOTE, 'flex-1')}>{t(`${step}.body`)}</p>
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
