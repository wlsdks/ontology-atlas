import { useAgentServer, useLocalVault, type LocalVaultState } from '@/entities/vault-session';
import { vaultValidationCounts } from '../../model/vault-validation-counts';

import { VaultAgentSetupPanel } from './VaultAgentSetupPanel';

/**
 * The folder's connection check, self-contained so its caller needs no vault plumbing and states
 * the same warning counts. Draws nothing until a folder is open: the caller asks for one.
 */
export function AgentSetupSection({ openerLabel }: { openerLabel: string }) {
  const localVault = useLocalVault('agentConfigStatus', 'handle', 'manifest', 'recentVaults', 'status');
  const serverAvailability = useAgentServer();
  if (localVault.status !== 'loaded') return null;
  return (
    <div data-testid="agent-setup-section" className="min-w-0">
      <VaultAgentSetupPanel
        canEditCurrent
        localVault={localVault}
        serverAvailability={serverAvailability}
        validationSummary={deriveValidationSummary(localVault)}
        // The check's guide link has no sheet to close here; the prop stays required, so a no-op is explicit.
        onOpenWorkflowGuide={() => undefined}
        openerLabel={openerLabel}
      />
    </div>
  );
}

function deriveValidationSummary(
  localVault: Pick<LocalVaultState, 'status' | 'manifest'>,
): { errorCount: number; warningCount: number } | null {
  if (localVault.status !== 'loaded' || !localVault.manifest) return null;
  return vaultValidationCounts(localVault.manifest);
}
