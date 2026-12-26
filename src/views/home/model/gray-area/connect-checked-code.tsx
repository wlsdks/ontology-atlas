import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { ConnectCode } from '@/features/gray-area';
import { useConnectFolder } from '@/shared/lib/project-source/use-connect-folder';
import { useTranslations } from 'use-intl';

/** Connects a code folder to the very project the check reads, from inside the check. */
export function ConnectCheckedCode({ vaultHandle, projectSlug, docs, nodes, isChecking, onConnected }: {
  vaultHandle: FileSystemDirectoryHandle | null;
  projectSlug: string;
  docs: readonly VaultDoc[];
  nodes: readonly KnowledgeGraphNode[];
  isChecking: boolean;
  onConnected: (rootPath: string) => void;
}) {
  const t = useTranslations('codeFolder');
  const { connect, busy, failed, proposed, isLooking } = useConnectFolder({ vaultHandle, docs, nodes, pickerTitle: t('pickerTitle'), proposeFor: projectSlug });
  return (
    <ConnectCode
      folder={proposed} isLooking={isLooking} isWorking={busy} isChecking={isChecking} hasFailed={failed}
      onConnect={(folder) => void connect(projectSlug, folder).then((rootPath) => { if (rootPath) onConnected(rootPath); })}
    />
  );
}
