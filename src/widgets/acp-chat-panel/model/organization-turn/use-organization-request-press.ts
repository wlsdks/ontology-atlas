import { useCallback, useEffect, useRef, useState } from 'react';

import { useOrganizationShapeRefresh } from './use-organization-shape-refresh';

/**
 * The press of a button that sends a request into an organization folder (read the sources, have
 * them corrected, find measures), from the press until the request is handed over: `read` builds
 * it, the shape file is made current, then `send` hands it over. A second press while one prepares
 * sends nothing, before any render could disable the button; a folder switched during the awaits,
 * a read that gives nothing or a failed shape-file write sends nothing. A failed read rejects.
 */
export function useOrganizationRequestPress(rootPath: string | null) {
  const refreshShapeFile = useOrganizationShapeRefresh();
  const pressingRef = useRef(false);
  const [preparing, setPreparing] = useState<string | null>(null);
  const openRootRef = useRef(rootPath);
  useEffect(() => {
    openRootRef.current = rootPath;
  }, [rootPath]);

  /** Answers whether the request was handed over. */
  const prepare = useCallback(async <Request,>(
    pressedFor: string,
    read: () => Promise<Request | null>,
    send: (request: Request) => void,
  ): Promise<boolean> => {
    if (pressingRef.current) return false;
    pressingRef.current = true;
    setPreparing(pressedFor);
    try {
      const request = await read();
      if (request === null || openRootRef.current !== pressedFor) return false;
      if (!(await refreshShapeFile()) || openRootRef.current !== pressedFor) return false;
      send(request);
      return true;
    } finally {
      pressingRef.current = false;
      setPreparing(null);
    }
  }, [refreshShapeFile]);

  return {
    /** A request for the open folder is being prepared. */
    preparing: preparing !== null && preparing === rootPath,
    prepare,
  };
}
