import { useLiveFact } from '@/shared/lib/live-fact/use-live-fact';

import { readStampOf } from './tauri-tickets';
import { LOOK_MS } from './use-tickets';

/** What moves with every change to a repository's tickets, `''` where nothing can say so; `undefined` until it was looked at. `null` looks at nothing. */
export function useTicketsStamp(repository: string | null): string | undefined {
  const { value } = useLiveFact(repository === null ? null : { name: 'stamp of the tickets', repository, everyMs: LOOK_MS }, async () => {
    const read = await readStampOf(repository!);
    return read.kind === 'known' ? read.stamp : '';
  });
  return value ?? undefined;
}
