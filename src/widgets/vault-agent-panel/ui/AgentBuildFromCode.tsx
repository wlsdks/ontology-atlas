import { useTranslations } from 'use-intl';

import { Chip } from '@/shared/ui';

import type { ConnectedCode } from '../model/use-connected-code';

/**
 * Build from code: one press sends a fixed request to build the map from the connected code, and
 * the turn runs like any other, through the app's MCP bridge, its write rule and undo. With no
 * connected code the action is off and one line says why.
 */
export function AgentBuildFromCode({
  code,
  busy,
  onBuild,
}: {
  code: ConnectedCode;
  /** A turn runs or a card applies. */
  busy: boolean;
  onBuild: () => void;
}) {
  const t = useTranslations('vaultAgentPanel');
  const ready = code === 'connected';
  return (
    <div className="mb-3 space-y-2">
      <Chip
        data-testid="construction-action"
        disabled={busy || !ready}
        aria-describedby="construction-line"
        title={t('construction.action')}
        onClick={onBuild}
      >
        {t('construction.action')}
      </Chip>
      <p id="construction-line" data-testid="construction-line" className="text-label text-[color:var(--color-text-secondary)]">
        {code === 'none' ? t('construction.noCode') : t('construction.boundary')}
      </p>
    </div>
  );
}
