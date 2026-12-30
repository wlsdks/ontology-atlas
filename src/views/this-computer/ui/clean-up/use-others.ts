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
 * the view. `wanted`: those a press found changed, which alone are measured again, for `onMeasured`.
 */
export function useOthers(root: string, isPressed: boolean, wanted: readonly string[], onMeasured: (other: OtherRepository) => void): Others {
  const [told, setTold] = useState<Told>({ repositories: [], hasMore: false });
  const [isMeasuring, setMeasuring] = useState(false);
  const going = useRef<Wait>({ isOver: true });
  // A press clears what stands on the page: a size that came later would not be of it.
  useEffect(() => {
    if (isPressed) going.current.isOver = true;
  }, [isPressed]);

  const setSize = (path: string, size: OtherSize) => setTold((before) => ({ ...before, repositories: before.repositories.map((each) => (each.path === path ? { ...each, size } : each)) }));
  const measure = async () => {
    const wait: Wait = { isOver: false };
    going.current = wait;
    setMeasuring(true);
    for (const { path, size } of told.repositories) {
      if (wait.isOver) break;
      if (size.kind === 'otherDisk') continue;
      setSize(path, { kind: 'measuring' });
      const now = await measureOther(path, root, wait);
      setSize(path, wait.isOver ? size : now);
    }
    wait.isOver = true;
    setMeasuring(false);
  };

  useEffect(() => {
    let isLeft = false;
    void listOf(root).then((list) => { if (!isLeft && list !== null) setTold(list); });
    return () => {
      isLeft = true;
      going.current.isOver = true;
    };
  }, [root]);
  // One at a time: a press turns to the next once it knows this one.
  const next = told.repositories.find(({ path }) => wanted.includes(path)) ?? null;
  const nextPath = next?.path;
  const hearNext = useEffectEvent((size: OtherSize) => {
    if (next === null) return;
    setSize(next.path, size);
    onMeasured({ ...next, size });
  });
  useEffect(() => {
    if (nextPath === undefined) return;
    const wait: Wait = { isOver: false };
    going.current = wait;
    void measureOther(nextPath, root, wait).then((size) => { if (!wait.isOver) hearNext(size); });
    return () => void (wait.isOver = true);
  }, [root, nextPath]);
  return { ...told, isMeasuring, measure: () => void (going.current.isOver && measure()) };
}
