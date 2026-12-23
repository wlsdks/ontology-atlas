export type TopologyFocusReturnTarget = "row" | "list" | "tab";

function focusIfPossible(element: HTMLElement | null): boolean {
  if (!element) return false;
  element.focus({ preventScroll: true });
  return element.ownerDocument.activeElement === element;
}

/** The closed row marked as holding the selection; read it before the selection is let go. */
export function rowHoldingSelection(root: ParentNode = document): string | null {
  return root.querySelector<HTMLElement>("[data-index-row][data-holds-selection]")?.dataset.indexRow ?? null;
}

/**
 * Hands focus back to the concept list: the first of `rowIds` it shows, else the row Tab enters it
 * by, else its fold button, else the tab it folds into. Never its search field, where the map's
 * letter keys would type.
 */
export function restoreTopologyFocusAfterDatasheetClose(
  rowIds: readonly (string | null)[],
  root: ParentNode = document,
): TopologyFocusReturnTarget | null {
  const rows = [...root.querySelectorAll<HTMLElement>("[data-index-row]")];
  for (const id of rowIds) {
    if (id !== null && focusIfPossible(rows.find((row) => row.dataset.indexRow === id) ?? null)) return "row";
  }
  if (focusIfPossible(rows.find((row) => row.tabIndex === 0) ?? null)) return "row";
  if (focusIfPossible(root.querySelector<HTMLElement>('[data-testid="topology-index-fold"]'))) return "list";
  if (focusIfPossible(root.querySelector<HTMLElement>('[data-testid="topology-index-tab"]'))) return "tab";
  return null;
}

function focusWasDropped(doc: Document = document): boolean {
  const active = doc.activeElement;
  return active === null || active === doc.body;
}

/**
 * Only a dropped focus moves, so a person who clicked elsewhere keeps it. Returns whether focus
 * landed.
 */
export function returnFocusIfDropped(testId: string, doc: Document = document): boolean {
  if (!focusWasDropped(doc)) return false;
  return focusIfPossible(doc.querySelector<HTMLElement>(`[data-testid="${testId}"]`));
}

function findReachable(testIds: readonly string[], doc: Document): HTMLElement | null {
  for (const testId of testIds) {
    for (const htmlElement of doc.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)) {
      if (htmlElement.closest("[inert]") || htmlElement.closest('[aria-hidden="true"]')) continue;
      if (htmlElement.getClientRects().length === 0) continue;
      return htmlElement;
    }
  }
  return null;
}

function focusIsStranded(doc: Document, leaving: Element | null): boolean {
  const active = doc.activeElement;
  if (active === null || active === doc.body) return true;
  if (leaving !== null && (active === leaving || leaving.contains(active))) return true;
  return active.closest("[inert]") !== null;
}

/**
 * A focus-intent step that hands focus to the first reachable of `testIds`. Only a stranded focus
 * moves (on `<body>`, in an inert frame, or still on `leaving`), so a person who moved on keeps their
 * place; the step is done then too. It waits, commit by commit, while none of them is reachable.
 */
export function strandedFocusStep(
  testIds: readonly string[],
  options: { leaving?: Element | null; doc?: Document } = {},
): () => boolean {
  const doc = options.doc ?? document;
  const leaving = options.leaving ?? null;
  return () => {
    if (!focusIsStranded(doc, leaving)) return true;
    const target = findReachable(testIds, doc);
    return target !== null && target !== leaving && focusIfPossible(target);
  };
}
