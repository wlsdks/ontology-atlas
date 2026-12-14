import { useEffect } from 'react';

/** Opens the disclosure of the row the address names (`/download#windows`), on load and on a later link to it. */
export function useOpenLinkedRow(): void {
  useEffect(() => {
    const open = () => {
      const row = window.location.hash.length > 1 ? document.getElementById(window.location.hash.slice(1)) : null;
      const details = row?.querySelector('details');
      if (details) details.open = true;
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);
}
