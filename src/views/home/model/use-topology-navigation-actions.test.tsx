import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useTopologyNavigationActions } from './use-topology-navigation-actions';

describe('agent map navigation during relation review', () => {
  it('clears the inspected relation when a generic node selection opens another node', () => {
    const setSelectedEdge = vi.fn();
    const setRouteState = vi.fn();
    const options = {
      setExpandAllActive: vi.fn(), setRouteState,
      topologyInspectorState: { panelDatasheetModel: null },
      topologyAgentOrchestration: { closeVaultAgent: vi.fn() },
      topologySourceReadiness: { unboundProjectSource: null },
      topologyIndexPresentation: { beginExpandedIndexSelection: vi.fn() },
      topologyGraphProjection: { projectBySlug: new Map() },
      topologyAuthoring: { setHoverEdge: vi.fn(), setMeaningEditorState: vi.fn(), setSelectedEdge, selectedEdge: null },
      topologyPreferences: { neural: false },
      topologyCanvasFocus: { interactionSelectedSlugRef: { current: null }, setFullDetailSlug: vi.fn(), setSelectedRelationActive: vi.fn(), setNodePopoverDismissed: vi.fn(), chatNodeIndex: new Map() },
      agentRuntimeController: { talkPresentationVisibleRef: { current: false } },
    } as Parameters<typeof useTopologyNavigationActions>[0];
    const { result } = renderHook(() => useTopologyNavigationActions(options));

    act(() => result.current.handleSelect('other', { keepIndexOpen: true }));

    expect(setSelectedEdge).toHaveBeenCalledExactlyOnceWith(null);
    expect(setRouteState).toHaveBeenCalledOnce();
    expect(options.topologyIndexPresentation.beginExpandedIndexSelection).toHaveBeenCalledOnce();
  });

  it.each([['project:a', 1], [undefined, 0]])('closing a relation opened from a line of %s selects that concept again', (openedFromId, selections) => {
    const setSelectedEdge = vi.fn();
    const setRouteState = vi.fn();
    const options = {
      setExpandAllActive: vi.fn(), setRouteState,
      topologyInspectorState: { panelDatasheetModel: null },
      topologyAgentOrchestration: { closeVaultAgent: vi.fn() },
      topologySourceReadiness: { unboundProjectSource: null },
      topologyIndexPresentation: { beginExpandedIndexSelection: vi.fn() },
      topologyGraphProjection: { projectBySlug: new Map() },
      topologyAuthoring: { setHoverEdge: vi.fn(), setMeaningEditorState: vi.fn(), setSelectedEdge, selectedEdge: { sourceId: 'project:a', targetId: 'b', relationType: 'depends_on', declaredBySlug: null, openedFromId } },
      topologyPreferences: { neural: false },
      topologyCanvasFocus: { interactionSelectedSlugRef: { current: null }, setFullDetailSlug: vi.fn(), setSelectedRelationActive: vi.fn(), setNodePopoverDismissed: vi.fn(), chatNodeIndex: new Map() },
      agentRuntimeController: { talkPresentationVisibleRef: { current: false } },
    } as Parameters<typeof useTopologyNavigationActions>[0];
    const { result } = renderHook(() => useTopologyNavigationActions(options));

    act(() => result.current.closeRelation());

    expect(setSelectedEdge).toHaveBeenCalledWith(null);
    expect(setRouteState).toHaveBeenCalledTimes(selections);
  });

  it('clears the selection when the panel closes in 3D, as in every view', () => {
    const setRouteState = vi.fn();
    const setNodePopoverDismissed = vi.fn();
    const interactionSelectedSlugRef = { current: 'capability:a' as string | null };
    const options = {
      setExpandAllActive: vi.fn(), setRouteState,
      topologyInspectorState: { panelDatasheetModel: null },
      topologyAgentOrchestration: { closeVaultAgent: vi.fn() },
      topologySourceReadiness: { unboundProjectSource: null },
      topologyIndexPresentation: { beginExpandedIndexSelection: vi.fn() },
      topologyGraphProjection: { projectBySlug: new Map() },
      topologyAuthoring: { setHoverEdge: vi.fn(), setMeaningEditorState: vi.fn(), setSelectedEdge: vi.fn(), selectedEdge: null },
      topologyPreferences: { neural: false },
      topologyCanvasFocus: { interactionSelectedSlugRef, setFullDetailSlug: vi.fn(), setSelectedRelationActive: vi.fn(), setNodePopoverDismissed, chatNodeIndex: new Map() },
      agentRuntimeController: { talkPresentationVisibleRef: { current: false } },
    } as Parameters<typeof useTopologyNavigationActions>[0];
    const { result } = renderHook(() => useTopologyNavigationActions(options));

    act(() => result.current.handleDatasheetClose());

    const update = setRouteState.mock.calls[0]![0] as (route: { selectedSlug: string | null; analysisMode: string }) => { selectedSlug: string | null };
    expect(update({ selectedSlug: 'capability:a', analysisMode: 'focus' }).selectedSlug).toBeNull();
    expect(interactionSelectedSlugRef.current).toBeNull();
    expect(setNodePopoverDismissed).not.toHaveBeenCalled();
  });
});

describe('what the agent reads moves the map only when a person steps to it', () => {
  function mapIntentOptions(presentationOpen: boolean) {
    const setRouteState = vi.fn();
    const setSelectedEdge = vi.fn();
    const options = {
      setExpandAllActive: vi.fn(), setRouteState,
      topologyInspectorState: { panelDatasheetModel: null },
      topologyAgentOrchestration: { closeVaultAgent: vi.fn() },
      topologySourceReadiness: { unboundProjectSource: null },
      topologyIndexPresentation: { beginExpandedIndexSelection: vi.fn() },
      topologyGraphProjection: { projectBySlug: new Map() },
      topologyAuthoring: { setHoverEdge: vi.fn(), setMeaningEditorState: vi.fn(), setSelectedEdge, selectedEdge: null },
      topologyPreferences: { neural: false },
      topologyCanvasFocus: { interactionSelectedSlugRef: { current: null }, setFullDetailSlug: vi.fn(), setSelectedRelationActive: vi.fn(), setNodePopoverDismissed: vi.fn(), chatNodeIndex: new Map([['projects/framo', 'project:framo'], ['capabilities/cart', 'capability:cart']]) },
      agentRuntimeController: { talkPresentationVisibleRef: { current: presentationOpen } },
    } as Parameters<typeof useTopologyNavigationActions>[0];
    return { options, setRouteState, setSelectedEdge };
  }

  it("selects nothing for the agent's own read of one concept during its turn", () => {
    const { options, setRouteState } = mapIntentOptions(false);
    const { result } = renderHook(() => useTopologyNavigationActions(options));
    act(() => result.current.handleTalkMapIntent({ kind: 'focus', slug: 'projects/framo', toolCallId: 'read-project' }));
    expect(setRouteState).not.toHaveBeenCalled();
  });

  it('selects the concept of the scene a person steps to in the open flow presentation', () => {
    const { options, setRouteState } = mapIntentOptions(true);
    const { result } = renderHook(() => useTopologyNavigationActions(options));
    act(() => result.current.handleTalkMapIntent({ kind: 'focus', slug: 'projects/framo', toolCallId: 'read-project' }));
    expect(setRouteState).toHaveBeenCalledOnce();
    const update = setRouteState.mock.calls[0]![0] as (route: Record<string, unknown>) => { selectedSlug: string | null };
    expect(update({ selectedSlug: null, analysisMode: 'overview', pathSourceSlug: null, pathTargetSlug: null, impactMode: 'none' }).selectedSlug).toBe('project:framo');
  });
});
