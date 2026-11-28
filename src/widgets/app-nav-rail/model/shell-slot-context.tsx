import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { AppAddress } from '@/shared/lib/navigation/app-address';

/**
 * Reverse data flow from a leaf page to the rail in the layout: pages register values through
 * hooks, and the rail renders them without remounting.
 */
interface NavRailShellState {
  settingsSlot: ReactNode | null;
  hidden: boolean;
  contextAddresses: NavRailContextAddresses | null;
}

export interface NavRailContextAddresses {
  map?: AppAddress;
  docs?: AppAddress;
  projects?: AppAddress;
  agents?: AppAddress;
}

interface NavRailShellContextValue extends NavRailShellState {
  setSettingsSlot: (slot: ReactNode | null) => void;
  setHidden: (hidden: boolean) => void;
  setContextAddresses: (addresses: NavRailContextAddresses | null) => void;
}

const NavRailShellContext = createContext<NavRailShellContextValue | null>(null);

export function NavRailShellProvider({ children }: { children: ReactNode }) {
  const [settingsSlot, setSettingsSlot] = useState<ReactNode | null>(null);
  const [hidden, setHidden] = useState(false);
  const [contextAddresses, setContextAddresses] = useState<NavRailContextAddresses | null>(null);

  const value = useMemo(
    () => ({ settingsSlot, hidden, contextAddresses, setSettingsSlot, setHidden, setContextAddresses }),
    [settingsSlot, hidden, contextAddresses],
  );

  return (
    <NavRailShellContext.Provider value={value}>
      {children}
    </NavRailShellContext.Provider>
  );
}

function useNavRailShellContext(): NavRailShellContextValue {
  const ctx = useContext(NavRailShellContext);
  if (!ctx) {
    throw new Error(
      "NavRailShellContext is missing — this hook must render under <NavRailShellProvider> (mounted once in src/app/providers/AppShell.tsx).",
    );
  }
  return ctx;
}

export function useNavRailShellValue(): NavRailShellState {
  const { settingsSlot, hidden, contextAddresses } = useNavRailShellContext();
  return { settingsSlot, hidden, contextAddresses };
}

/**
 * Registers a page's settings UI in the rail's bottom slot; stabilise `slot` with useMemo. Clears
 * on unmount.
 */
export function useNavRailSettingsSlot(slot: ReactNode | null): void {
  const { setSettingsSlot } = useNavRailShellContext();
  useEffect(() => {
    setSettingsSlot(slot);
    return () => setSettingsSlot(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot]);
}

/**
 * Swaps rail item addresses for context deep links; null or empty keys keep the default. Clears on
 * unmount.
 */
export function useNavRailContextAddresses(addresses: NavRailContextAddresses | null): void {
  const { setContextAddresses } = useNavRailShellContext();
  useEffect(() => {
    setContextAddresses(addresses);
    return () => setContextAddresses(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addresses]);
}
