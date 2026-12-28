import { setLoadRead } from './tauri-work-status';

/** What reads load on this page now: a screen of Work, the bar at the foot of the window. Rust answers all of them from one reading. */
let readers = 0;

/** Counts one in, and answers its way out: the last to leave tells Rust to stop. */
export function readsLoad(): () => void {
  readers += 1;
  return () => {
    readers -= 1;
    if (readers === 0) void setLoadRead(false);
  };
}
