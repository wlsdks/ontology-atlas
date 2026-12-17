import { useEffect, useMemo, useState } from 'react';

import type { MapCheckReading } from '@/entities/library-round';

import { type MapCheckRecheck, selectMapCheckRecheck } from './map-check-recheck';
import type { MapCheckRunnerValue } from './rounds-runner-value';

type Source = Pick<MapCheckRunnerValue, 'readFinished' | 'finishedId'>;

/**
 * Reads the last finished check's file while the caller is mounted, and again when a check finishes.
 * Call it from the part of the screen that lists the findings: nothing else holds them.
 */
export function useMapCheckRecheck(source: Source | null): MapCheckRecheck {
  const readFinished = source?.readFinished ?? null;
  const finishedId = source?.finishedId ?? null;
  const [held, setHeld] = useState<{ readFinished: Source['readFinished']; reading: MapCheckReading } | null>(null);
  useEffect(() => {
    if (!readFinished) return;
    let left = false;
    void readFinished().then((reading) => {
      if (!left) setHeld({ readFinished, reading });
    });
    return () => {
      left = true;
    };
  }, [readFinished, finishedId]);
  // Another folder has another reader, so its predecessor's findings never show.
  const reading = held && held.readFinished === readFinished ? held.reading : null;
  return useMemo(() => selectMapCheckRecheck(reading), [reading]);
}
