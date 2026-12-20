import { useCallback } from 'react';
import { useNavigate } from '@tanstack/react-router';

import { useVaultConnectors } from '@/features/mcp-connectors';
import { MCP_CONNECTORS_ADDRESS } from '@/shared/config/destinations';
import { navigateWithCrossfade } from '@/shared/lib/navigation/route-crossfade';
import type { NoteVaultFile, NoteVaultPick, NoteVaultScan } from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';
import { LibraryImportDialog } from '@/widgets/library-import';

/**
 * The Library's import dialog, opened on a note vault dropped on this screen: the same confirm,
 * nothing ticked on a first bring. Mounted only once a vault was dropped, so the folder's service
 * setup is read only then. This screen starts no import conversation, so a service tile behind
 * Back says where one runs instead.
 */
export function OrganizationNoteVaultDialog({
  handle,
  rootPath,
  vault,
  busy,
  onClose,
  onAddFiles,
  onCopy,
}: {
  handle: FileSystemDirectoryHandle | null;
  rootPath: string;
  vault: NoteVaultPick | null;
  busy: boolean;
  onClose: () => void;
  onAddFiles: () => void;
  onCopy: (scan: NoteVaultScan, files: NoteVaultFile[]) => void;
}) {
  const connectors = useVaultConnectors(handle);
  const navigate = useNavigate({ from: '/$locale' });
  const openConnectorSettings = useCallback(() => {
    navigateWithCrossfade(MCP_CONNECTORS_ADDRESS, () => void navigate(MCP_CONNECTORS_ADDRESS));
  }, [navigate]);
  return (
    <LibraryImportDialog
      open={vault !== null}
      onClose={onClose}
      setup={connectors.setup}
      onSetupSaved={() => void connectors.reload()}
      onAddFiles={onAddFiles}
      onBrief={() => undefined}
      canRunAgent={false}
      onOpenAdvanced={openConnectorSettings}
      nativeRootPath={rootPath}
      droppedNoteVault={vault}
      busy={busy}
      onCopyNoteVault={onCopy}
    />
  );
}
