import { useLayoutEffect, useRef, useState } from "react";

import { useShorterUntilFits } from "../../lib/use-shorter-until-fits";

/** The folder in the room the name leaves: whole, then its last part, then nothing, for a letter of it says nothing. */
export function FolderBeside({ path, beside }: {
  path: string;
  /** What else stands in the row, for it takes room too. */
  beside: string;
}) {
  const boxRef = useRef<HTMLSpanElement | null>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const row = boxRef.current?.parentElement;
    if (!row) return undefined;
    const measure = () => setRoom(row.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  const folder = path.slice(0, path.lastIndexOf("/"));
  const last = folder.slice(folder.lastIndexOf("/") + 1);
  const forms = last === folder ? [folder, ""] : [folder, `…/${last}`, ""];
  const at = useShorterUntilFits(boxRef, forms.length, `${path}|${beside}|${room}`);
  return (
    <span ref={boxRef} title={path} data-testid="git-pane-folder" className="max-w-max min-w-0 grow basis-0 overflow-hidden empty:-ml-3 font-mono text-label whitespace-nowrap text-[color:var(--color-text-tertiary)]">
      {forms[at]}
    </span>
  );
}
