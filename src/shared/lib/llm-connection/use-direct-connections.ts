import { useEffect, useState } from 'react';

import {
  isLocalEndpointReady,
  readLocalEndpoint,
  subscribeLocalEndpointChange,
  type LocalEndpointSettings,
} from './local-endpoint';
import { LOCAL_PROVIDER, SECRET_PROVIDERS, secretStatus, subscribeSecretChange, type ConnectionProvider } from './tauri-secrets';

export interface DirectConnections {
  /** Set-up direct connections in default order; null until the keychain has answered. */
  providers: readonly ConnectionProvider[] | null;
  /** The connect-by-address settings, when a model is chosen there. */
  localEndpoint: LocalEndpointSettings | null;
}

/** The last answer, so a screen opened again names its connection in its first render, not a moment later as another one. */
let lastRead: DirectConnections = { providers: null, localEndpoint: null };

/**
 * Which direct connections this computer has: a typed address with a chosen model first (reached
 * only by someone who verified it and chose a model, so it leads), then each vendor with a stored
 * key in `secrets.rs`'s allowlist order. Only "there is a key" is read, never the key. Re-read when
 * the settings sheet saves a key or an address.
 */
export function useDirectConnections(): DirectConnections {
  const [connections, setConnections] = useState(lastRead);
  const [changeNonce, setChangeNonce] = useState(0);

  useEffect(() => {
    const bump = () => setChangeNonce((value) => value + 1);
    const offSecret = subscribeSecretChange(bump);
    const offLocal = subscribeLocalEndpointChange(bump);
    return () => {
      offSecret();
      offLocal();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const local = readLocalEndpoint();
      const localEndpoint = isLocalEndpointReady(local) ? local : null;
      const providers: ConnectionProvider[] = localEndpoint ? [LOCAL_PROVIDER] : [];
      for (const candidate of SECRET_PROVIDERS) {
        const status = await secretStatus(candidate);
        if (cancelled) return;
        if (status?.stored) providers.push(candidate);
      }
      if (cancelled) return;
      lastRead = { providers, localEndpoint };
      setConnections(lastRead);
    })();
    return () => {
      cancelled = true;
    };
  }, [changeNonce]);

  return connections;
}
