import { useEffect, useState } from 'react';

import { MOTION } from '@/shared/motion';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { FeatureStagePulse } from '@/shared/ui';

import type { StarFolder } from '../model/folder-star';

const TRAVEL_MS = MOTION.choreography.duration * 1000;
/** As long still as moving, so one light is over before the eye expects the next. */
const PERIOD_MS = TRAVEL_MS * 2;
/** The Map sleeps after half a minute with no hand on it (`docs/DESIGN-SYSTEM.md`), and so does this. */
const LIGHTS_BEFORE_SLEEP = Math.floor(30_000 / PERIOD_MS);
/** Steps through the folders so two lights in a row never start beside each other. */
const STEP = 5;

/** One light from a folder home to the project, then stillness as long again, until nobody moves. */
export function RestingLight({ star }: { star: readonly StarFolder[] }) {
  const [turn, setTurn] = useState(0);
  const [asleepAt, setAsleepAt] = useState(LIGHTS_BEFORE_SLEEP);
  const asleep = turn >= asleepAt;
  useEffect(() => {
    if (asleep) return undefined;
    return holdFor(() => setTurn((was) => (document.visibilityState === 'hidden' ? was : was + 1)), PERIOD_MS);
  }, [asleep, turn]);
  useEffect(() => {
    if (!asleep) return undefined;
    const wake = () => setAsleepAt(turn + LIGHTS_BEFORE_SLEEP);
    window.addEventListener('pointermove', wake, { once: true, passive: true });
    window.addEventListener('keydown', wake, { once: true });
    return () => {
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [asleep, turn]);

  const byPath = new Map(star.map((folder) => [folder.path, folder]));
  const holdsOthers = new Set(star.map((folder) => folder.parent));
  const leaves = star.filter((folder) => folder.path !== '' && !holdsOthers.has(folder.path));
  if (asleep || turn === 0 || leaves.length === 0) return null;
  const way: StarFolder[] = [];
  for (let at: StarFolder | undefined = leaves[(turn * STEP) % leaves.length]; at; at = at.parent === null ? undefined : byPath.get(at.parent)) way.push(at);
  const d = way.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  return <FeatureStagePulse key={turn} d={d} engaged={false} reduced={false} />;
}
