import { useRef, useState } from 'react';

/** One save of a server at a time: its own control takes no second press meanwhile, and the others wait. */
export interface OneSave {
  waits: (control: string) => boolean;
  run: (control: string, save: () => Promise<unknown>) => void;
}

export function useOneSave(): OneSave {
  const running = useRef<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const holdFor = (control: string | null) => {
    running.current = control;
    setShown(control);
  };
  return {
    waits: (control) => shown !== null && shown !== control,
    run: (control, save) => {
      if (running.current !== null) return;
      holdFor(control);
      void save().finally(() => holdFor(null));
    },
  };
}
