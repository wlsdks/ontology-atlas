import type { ReactNode } from 'react';

import type { VaultDoc } from '@/entities/docs-vault';
import { ConnectAnotherFolder } from '@/features/project-source-binding';
import { useOntologyInsight } from '@/features/vault-ontology';
import { PREVIEW_STAGE_LINK_CLASS } from '@/shared/ui';

const NO_DOCS: readonly VaultDoc[] = [];
const NO_NODES: NonNullable<ReturnType<typeof useOntologyInsight>['insight']>['nodes'] = [];

/** Whose connection Harness read, and what to do once another folder is connected in its place. */
export interface HarnessConnection {
  vaultHandle: FileSystemDirectoryHandle;
  projectSlug: string;
  docs: readonly VaultDoc[] | undefined;
  onConnected: () => void;
}

/** Connects the folder at `rootPath`, or the one then picked, in place of the one Harness cannot read. */
export function HarnessAnotherFolder({ connection, rootPath, className = PREVIEW_STAGE_LINK_CLASS, children }: {
  connection: HarnessConnection;
  rootPath?: string;
  className?: string;
  children: ReactNode;
}) {
  const { insight } = useOntologyInsight();
  return <ConnectAnotherFolder
    vaultHandle={connection.vaultHandle}
    projectSlug={connection.projectSlug}
    docs={connection.docs ?? NO_DOCS}
    nodes={insight?.nodes ?? NO_NODES}
    rootPath={rootPath}
    onConnected={connection.onConnected}
    className={className}
  >{children}</ConnectAnotherFolder>;
}
