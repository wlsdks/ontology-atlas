import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';

/** The chosen row alone shows its lines, unless the person closed it: the pane beside them is about that row. */
export function useOpenRow(chosen: string | null, choose: (key: string) => void): { isOpen: (key: string) => boolean; press: (key: string) => void } {
  const [closed, setClosed] = useArrivalMemory<string | null>(`${useVaultSessionIdentityScope()}:recheck-closed`, null);
  const isOpen = (key: string) => key === chosen && key !== closed;
  const press = (key: string) => {
    setClosed(isOpen(key) ? key : null);
    choose(key);
  };
  return { isOpen, press };
}
