import { type ComponentProps, useState } from "react";

import { OntologyMapDetailPanel } from "@/widgets/ontology-map";

type PanelProps = ComponentProps<typeof OntologyMapDetailPanel>;

/**
 * The concept panel, which leaves as it stood. Letting a concept go empties what the page knows about
 * it at once, so the closing panel keeps everything it was last given while open: a warning or an
 * action that went first would read as settled by the press.
 */
export function LeavingDetailPanel(live: PanelProps) {
  const [shown, setShown] = useState(live);
  if (live.open && shown !== live) setShown(live);
  return <OntologyMapDetailPanel {...(live.open ? live : shown)} open={live.open} onExited={live.onExited} />;
}
