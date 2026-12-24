import { type VaultSidecar } from './sidecar-paths';
import { type VaultSidecarStatuses, readVaultSidecars } from './vault-sidecars';

export interface SidecarReading {
  /** The states no reading begun later has already given. Ask once, as they are shown. */
  take(): Partial<VaultSidecarStatuses>;
}

/**
 * The readings of the open folder's hidden files. They overlap: a slow check may end after the reading
 * a watcher asked for since, and what it read first is older. Each state goes only forward.
 */
export class SidecarReadings {
  private begun = 0;
  private readonly shownFrom = new Map<VaultSidecar, number>();

  async read(handle: FileSystemDirectoryHandle, sidecars: readonly VaultSidecar[]): Promise<SidecarReading> {
    const at = (this.begun += 1);
    const statuses = await readVaultSidecars(handle, sidecars);
    return {
      take: () => {
        const newer = sidecars.filter((sidecar) => (this.shownFrom.get(sidecar) ?? 0) <= at);
        for (const sidecar of newer) this.shownFrom.set(sidecar, at);
        return Object.fromEntries(newer.map((sidecar) => [sidecar, statuses[sidecar]]));
      },
    };
  }
}
