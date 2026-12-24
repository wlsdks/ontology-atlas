import { useEffect, useMemo, useState } from 'react';
import { readAnalyses, type AnalysesRead } from '@/entities/analysis-record';

/** What the archive of the open folder tells; `null` until it was read. */
export function useInvestigationHistory(handle: FileSystemDirectoryHandle | null | undefined): AnalysesRead | null {
  // Previous React state may survive on an alternate fiber. Keep only an opaque
  // scope token there, so historical UI state cannot retain an earlier folder.
  const scope = useMemo(() => (handle ? Symbol('investigation-history') : null), [handle]);
  const [state, setState] = useState<{ scope: symbol; told: AnalysesRead } | null>(null);
  useEffect(() => {
    if (!handle || !scope) return;
    let closed = false;
    let sequence = 0;
    const load = async () => {
      const ticket = ++sequence;
      const told = await readAnalyses(handle);
      if (!closed && ticket === sequence) setState({ scope, told });
    };
    void load();
    window.addEventListener('atlas-analysis-records-changed', load);
    return () => {
      closed = true;
      window.removeEventListener('atlas-analysis-records-changed', load);
    };
  }, [handle, scope]);
  return handle && state?.scope === scope ? state.told : null;
}
