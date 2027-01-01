import { useEffect } from 'react';

import { knowForClosedWindow } from '@/shared/lib/desktop-shell/closed-window';

import { keepsAwake } from '../model/keeps-awake';

/** Draws nothing: Rust sees which agents work and holds the Mac awake (`src-tauri/src/app_shell/keeps_awake.rs`). */
export function KeepsAwake() {
  const isOn = keepsAwake.use();
  useEffect(() => {
    knowForClosedWindow({ keepsAwake: isOn });
    return () => knowForClosedWindow({ keepsAwake: false });
  }, [isOn]);
  return null;
}
