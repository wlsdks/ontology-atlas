import { useEffect, useRef } from 'react';

import { Button } from './button';

/** A second press of what began the run lands here: it stands where that press stood. */
const STOP_DEAF_MS = 600;

export function StopButton({ label, testId, onStop, size = 'sm', disabled }: { label: string; testId: string; onStop: () => void; size?: 'xs' | 'sm'; disabled?: boolean }) {
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);
  const press = () => {
    if (performance.now() - shownAt.current >= STOP_DEAF_MS) onStop();
  };
  return (
    <Button size={size} variant="outline" className="flex-none" disabled={disabled} onClick={press} data-testid={testId}>
      <span aria-hidden className="size-[9px] bg-current" />
      {label}
    </Button>
  );
}
