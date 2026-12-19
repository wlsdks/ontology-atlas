import { useEffect, useState } from 'react';

/**
 * For you names one question on arrival (`?line=<slug>:<line>`). The address is read once, when the
 * open folder's rows first stand (`read`): the line is selected if the rows hold it, and dropped from
 * the address either way, so a line that appears later never selects itself and a reload keeps the
 * selection free. `select` runs while the page renders, so the list never shows another row first.
 */
export function useLineArrival({
  line,
  read,
  folder,
  holds,
  select,
  drop,
}: {
  line: string | undefined;
  read: boolean;
  /** The open folder, so the same line in another folder is a new arrival. */
  folder: string;
  holds: (key: string) => boolean;
  select: (key: string) => void;
  drop: () => void;
}): void {
  const stamp = line && read ? `${folder}\u0000${line}` : null;
  const [arrived, setArrived] = useState<string | null>(null);
  if (stamp && line && arrived !== stamp) {
    setArrived(stamp);
    if (holds(line)) select(line);
  }
  useEffect(() => {
    if (stamp) drop();
  }, [stamp, drop]);
}
