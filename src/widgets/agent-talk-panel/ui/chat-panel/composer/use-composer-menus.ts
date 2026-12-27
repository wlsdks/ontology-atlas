import { useCallback, useEffect, useRef, useState } from 'react';

export function useHistoryMenu({ sessionCount }: { sessionCount: number }) {
  const [historyOpen, setHistoryOpen] = useState(false);

  const historyListRef = useRef<HTMLUListElement | null>(null);
  const [historyEdge, setHistoryEdge] = useState({ top: false, bottom: false });
  const measureHistoryEdges = useCallback(() => {
    const list = historyListRef.current;
    if (!list) return;
    const top = list.scrollTop > 1;
    const bottom = list.scrollTop < list.scrollHeight - list.clientHeight - 1;
    setHistoryEdge((previous) =>
      previous.top === top && previous.bottom === bottom ? previous : { top, bottom },
    );
  }, []);
  useEffect(() => {
    if (!historyOpen) return;
    measureHistoryEdges();
  }, [historyOpen, measureHistoryEdges, sessionCount]);
  return { historyOpen, setHistoryOpen, historyListRef, historyEdge, measureHistoryEdges };
}
