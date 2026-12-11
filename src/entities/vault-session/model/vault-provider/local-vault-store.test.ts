import v8 from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { LocalVaultState } from './local-vault-context';
import { createLocalVaultStore } from './local-vault-store';

const stateWith = (fields: Partial<LocalVaultState>) => ({ status: 'loaded', manifest: null, ...fields }) as LocalVaultState;

describe('createLocalVaultStore', () => {
  it('keeps no folder a screen read once that screen has stopped reading', async () => {
    v8.setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const store = createLocalVaultStore(stateWith({}));
    const earlier = (() => {
      const manifest = { docs: [] } as unknown as LocalVaultState['manifest'];
      store.publish(stateWith({ manifest }));
      // A screen reads the open folder, then leaves (the first-run door once the map opens).
      store.reader(['status', 'manifest'])();
      return new WeakRef(manifest!);
    })();
    // Another folder opens while a screen that names other fields keeps reading.
    store.publish(stateWith({ manifest: { docs: [] } as unknown as LocalVaultState['manifest'] }));
    store.reader(['status'])();
    await new Promise((resolve) => setTimeout(resolve, 0));
    collect();

    expect(earlier.deref(), 'the earlier folder outlives the screen that read it').toBeUndefined();
  });
});
