import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';

interface Folds {
  /** Rows a person opened; they stay open while another is chosen. */
  opened: readonly string[];
  /** The chosen row, once the person closed it. */
  closed: string | null;
}

const NONE: Folds = { opened: [], closed: null };

/** Which rows show their lines: the chosen one unless it was closed, and each one opened before it. */
export function useOpenRows(chosen: string | null, choose: (key: string) => void): { isOpen: (key: string) => boolean; press: (key: string) => void } {
  const [{ opened, closed }, setFolds] = useArrivalMemory(`${useVaultSessionIdentityScope()}:recheck-open`, NONE);
  const isOpen = (key: string) => opened.includes(key) || (key === chosen && key !== closed);
  const press = (key: string) => {
    const others = opened.filter((other) => other !== key);
    if (key === chosen) setFolds(isOpen(key) ? { opened: others, closed: key } : { opened: [...others, key], closed: null });
    else {
      const stays = chosen !== null && isOpen(chosen) ? [...others.filter((other) => other !== chosen), chosen] : others;
      setFolds({ opened: [...stays, key], closed: null });
    }
    choose(key);
  };
  return { isOpen, press };
}
