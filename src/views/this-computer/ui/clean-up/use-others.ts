import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { listBuildOutputElsewhere } from '@/shared/lib/work-status/tauri-build-output';

import { measureOther, type OtherRepository, type OtherSize, type Wait } from '../../model/clean-up-others';

export interface Others {
  repositories: readonly OtherRepository[];
  /** There are more than are listed. */
  hasMore: boolean;
  isMeasuring: boolean;
  measure: () => void;
}

type Told = Pick<Others, 'repositories' | 'hasMore'>;

/** Their names, none measured; `null` where they could not be listed. */
async function listOf(root: string): Promise<Told | null> {
  const reply = await listBuildOutputElsewhere(root);
  if (reply.kind !== 'ok' || reply.value === null) return null;
  const { repositories, hasMore } = reply.value;
  return { repositories: repositories.map((each) => ({ ...each, size: { kind: each.isOnSameDisk ? 'unmeasured' : 'otherDisk' } })), hasMore };
}

/**
 * The other repositories opened in Atlas: their names at once, their sizes one after another on a press, both gone with
 * the view. `changed`: those whose sizes a press found untrue; all are measured again then.
 */
export function useOthers(root: string, isPressed: boolean, changed: readonly string[]): Others {
  const [told, setTold] = useState<Told>({ repositories: [], hasMore: false });
  const [isMeasuring, setMeasuring] = useState(false);
  const going = useRef<Wait>({ isOver: true });
  // A press clears what stands on the page: a size that came later would not be of it.
  useEffect(() => {
    if (isPressed) going.current.isOver = true;
  }, [isPressed]);

  const setSize = (path: string, size: OtherSize) => setTold((before) => ({ ...before, repositories: before.repositories.map((each) => (each.path === path ? { ...each, size } : each)) }));
  const measureAll = async (repositories: readonly OtherRepository[]) => {
    const wait: Wait = { isOver: false };
    going.current = wait;
    setMeasuring(true);
    for (const { path, size } of repositories) {
      if (wait.isOver) break;
      if (size.kind === 'otherDisk') continue;
      setSize(path, { kind: 'measuring' });
      const now = await measureOther(path, root, wait);
      setSize(path, wait.isOver ? size : now);
    }
    wait.isOver = true;
    setMeasuring(false);
  };

  const measureAgain = useEffectEvent(measureAll);
  const hasChanged = changed.length > 0;
  const listedFor = useRef<string | null>(null);
  useEffect(() => {
    if (listedFor.current === root && !hasChanged) return;
    let isLeft = false;
    void listOf(root).then((list) => {
      if (isLeft || list === null) return;
      listedFor.current = root;
      setTold(list);
      if (hasChanged) void measureAgain(list.repositories);
    });
    return () => void (isLeft = true);
  }, [root, hasChanged]);
  useEffect(() => () => void (going.current.isOver = true), [root]);
  return { ...told, isMeasuring, measure: () => void (going.current.isOver && measureAll(told.repositories)) };
}
