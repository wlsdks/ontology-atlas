import { render } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useTopologyCreateIntent } from './use-topology-create-intent';

/** The page's own state, as HomePage holds it, and a record of what each commit drew. */
function Page({ intent, canCreate, seen, setRouteState }: {
  intent: boolean; canCreate: boolean; seen: boolean[]; setRouteState: () => void;
}) {
  const [createNodeOpen, setCreateNodeOpen] = useState(false);
  const [ontologySearchOpen, setOntologySearchOpen] = useState(true);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [, setDocsDrawerOpen] = useState(false);
  const [, setFullDetailSlug] = useState<string | null>(null);
  useTopologyCreateIntent({
    placeRoot: null, createNodeIntent: intent, ontologySearchOpen, shortcutsOpen, setOntologySearchOpen, setShortcutsOpen,
    setDocsDrawerOpen, setRouteState, topologyCanvasFocus: { setFullDetailSlug },
    topologyAuthoring: { canCreateNode: canCreate, createNodeOpen, setCreateNodeOpen, createSelection: null, firstKindToMake: null },
  });
  useLayoutEffect(() => {
    seen.push(createNodeOpen && !ontologySearchOpen);
  });
  return null;
}

describe('useTopologyCreateIntent', () => {
  it('opens the form in the first commit that reads the address asking for it', () => {
    const seen: boolean[] = [];
    render(<Page intent canCreate seen={seen} setRouteState={vi.fn()} />);
    expect(seen[0]).toBe(true);
  });

  it('opens it once a folder can take it, and not again for the same ask', () => {
    const seen: boolean[] = [];
    const setRouteState = vi.fn();
    const view = render(<Page intent canCreate={false} seen={seen} setRouteState={setRouteState} />);
    expect(seen.at(-1)).toBe(false);
    view.rerender(<Page intent canCreate seen={seen} setRouteState={setRouteState} />);
    expect(seen.at(-1)).toBe(true);
    // The ask leaves the address, in place, so Back cannot make it again.
    expect(setRouteState).toHaveBeenCalledTimes(1);
    expect(setRouteState).toHaveBeenCalledWith(expect.any(Function), { replace: true });
  });
});
