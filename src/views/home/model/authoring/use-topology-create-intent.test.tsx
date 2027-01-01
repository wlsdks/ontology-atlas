import { fireEvent, render, screen } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { noteCodeFolder } from '@/shared/lib/vault-folder/project-vault-dir';
import { useTopologyCreateIntent } from './use-topology-create-intent';

/** The page's own state, as HomePage holds it, and a record of what each commit drew. */
function Page({ intent, canCreate, seen, setRouteState, placeRoot = null, askForMapIn = () => undefined }: {
  intent: boolean; canCreate: boolean; seen: boolean[]; setRouteState: () => void; placeRoot?: string | null; askForMapIn?: (project: string) => void;
}) {
  const [createNodeOpen, setCreateNodeOpen] = useState(false);
  const [ontologySearchOpen, setOntologySearchOpen] = useState(true);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [, setDocsDrawerOpen] = useState(false);
  const [, setFullDetailSlug] = useState<string | null>(null);
  const { openCreateNode } = useTopologyCreateIntent({
    askForMapIn, placeRoot, createNodeIntent: intent, ontologySearchOpen, shortcutsOpen, setOntologySearchOpen, setShortcutsOpen,
    setDocsDrawerOpen, setRouteState, topologyCanvasFocus: { setFullDetailSlug },
    topologyAuthoring: { canCreateNode: canCreate, createNodeOpen, setCreateNodeOpen, createSelection: null, firstKindToMake: null },
  });
  useLayoutEffect(() => {
    seen.push(createNodeOpen && !ontologySearchOpen);
  });
  return <button type="button" onClick={() => openCreateNode()}>New</button>;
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

  it.each(['address', 'press'])('asks where the map of code without one goes, and opens no form among the code (%s)', (by) => {
    noteCodeFolder('/work/shop', 'beside');
    const [seen, askForMapIn] = [[] as boolean[], vi.fn()];
    render(<Page intent={by === 'address'} canCreate seen={seen} setRouteState={vi.fn()} placeRoot="/work/shop" askForMapIn={askForMapIn} />);
    if (by === 'press') fireEvent.click(screen.getByRole('button'));
    expect(askForMapIn).toHaveBeenCalledExactlyOnceWith('/work/shop', 'hand');
    expect(seen).not.toContain(true);
  });
});
