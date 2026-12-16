import { useCallback, useState } from 'react';

/**
 * Whether the person accepted the consent sheet for the folder and connection in use now
 * (`conversationResourceKey`). Any change, including back to one accepted before, asks again: the
 * sheet names what is read and where it goes. `connection` is null while no direct connection
 * answers here.
 */
export function useConnectionConsent(connection: string | null) {
  const [consent, setConsent] = useState({ seen: connection, accepted: null as string | null });
  let current = consent;
  if (consent.seen !== connection) {
    current = { seen: connection, accepted: null };
    setConsent(current);
  }
  /** Takes the connection the sheet named, so a press that lands after a switch accepts nothing. */
  const accept = useCallback((shown: string) => {
    setConsent((latest) => (latest.seen === shown ? { ...latest, accepted: shown } : latest));
  }, []);
  return { accepted: connection !== null && current.accepted === connection, accept };
}
