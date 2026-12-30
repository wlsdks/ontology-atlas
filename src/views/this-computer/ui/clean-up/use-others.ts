import { useEffect, useRef, useState } from 'react';

import { listBuildOutputElsewhere } from '@/shared/lib/work-status/tauri-build-output';

import { measureOther, type OtherRepository, type OtherSize, type Wait } from '../../model/clean-up-others';

export interface Others {
  repositories: readonly OtherRepository[];
  /** There are more than are listed. */
  hasMore: boolean;
  isMeasuring: boolean;
  measure: () => void;
}

/** The other repositories opened in Atlas: their names at once, their sizes one after another on a press, both gone with the view. */
export function useOthers(root: string, isPressed: boolean): Others {
  const [told, setTold] = useState<{ repositories: readonly OtherRepository[]; hasMore: boolean }>({ repositories: [], hasMore: false });
  const [isMeasuring, setMeasuring] = useState(false);
  const going = useRef<Wait>({ isOver: true });
  useEffect(() => {
    let isLeft = false;
    void listBuildOutputElsewhere(root).then((reply) => {
      if (isLeft || reply.kind !== 'ok' || reply.value === null) return;
      setTold({ repositories: reply.value.repositories.map((each) => ({ ...each, size: { kind: 'unmeasured' } })), hasMore: reply.value.hasMore });
    });
    return () => {
      isLeft = true;
      going.current.isOver = true;
    };
  }, [root]);
  // A press clears what stands on the page: a size that came later would not be of it.
  useEffect(() => {
    if (isPressed) going.current.isOver = true;
  }, [isPressed]);

  const setSize = (path: string, size: OtherSize) => setTold((before) => ({ ...before, repositories: before.repositories.map((each) => (each.path === path ? { ...each, size } : each)) }));
  const measureAll = async () => {
    const wait: Wait = { isOver: false };
    going.current = wait;
    setMeasuring(true);
    for (const { path, size } of told.repositories) {
      if (wait.isOver) break;
      setSize(path, { kind: 'measuring' });
      const now = await measureOther(path, root, wait);
      setSize(path, wait.isOver ? size : now);
    }
    wait.isOver = true;
    setMeasuring(false);
  };
  return { ...told, isMeasuring, measure: () => void (going.current.isOver && measureAll()) };
}
