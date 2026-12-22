// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beginMapNavigation, cancelMapNavigation, completeMapNavigation, isBeforeMapPress, landMapNavigationFocus, readMapNavigationPending } from './map-navigation-pending';
import { ROUTE_CROSSFADE_FALLBACK_MS as COVER_MS } from './route-crossfade';
import { useUnsavedText } from './unsaved-text';

describe('map navigation pending', () => {
  let frames: FrameRequestCallback[];
  const frame = () => frames.shift()?.(0);
  beforeEach(() => {
    vi.useFakeTimers();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  });
  afterEach(() => { cancelMapNavigation(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('publishes pending before navigation and gives it a paint boundary', () => {
    const navigate = vi.fn();
    const id = beginMapNavigation(navigate, '/mcp/');
    expect(readMapNavigationPending()).toMatchObject({ id, from: '/mcp/', phase: 'preparing' });
    expect(navigate).not.toHaveBeenCalled();
    frame();
    expect(navigate).not.toHaveBeenCalled();
    frame();
    expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(COVER_MS);
    expect(navigate).toHaveBeenCalledOnce();
    expect(readMapNavigationPending()?.id).toBe(id);
    completeMapNavigation(id);
    expect(readMapNavigationPending()).toBeNull();
  });

  it('leaves the old pane only once the cover has faded in and a frame has painted', () => {
    const navigate = vi.fn();
    beginMapNavigation(navigate, '/mcp/');
    vi.advanceTimersByTime(COVER_MS - 1);
    frame(); frame();
    expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(navigate).toHaveBeenCalledOnce();

    cancelMapNavigation();
    const later = vi.fn();
    beginMapNavigation(later, '/mcp/');
    vi.advanceTimersByTime(COVER_MS);
    expect(later).not.toHaveBeenCalled();
    frame(); frame();
    expect(later).toHaveBeenCalledOnce();
  });

  it('raises no cover over text the leave question is about to ask about', () => {
    const { result, unmount } = renderHook(() => useUnsavedText(true));
    const navigate = vi.fn();
    expect(beginMapNavigation(navigate, '/changes/')).toBeNull();
    expect(navigate).toHaveBeenCalledOnce();
    expect(readMapNavigationPending()).toBeNull();
    act(() => result.current());
    unmount();
    expect(beginMapNavigation(navigate, '/changes/')).not.toBeNull();
  });

  it('cancels queued navigation and ignores an earlier frame completion', () => {
    const first = vi.fn();
    const old = beginMapNavigation(first, '/mcp/');
    cancelMapNavigation();
    frame(); frame();
    vi.advanceTimersByTime(COVER_MS);
    expect(first).not.toHaveBeenCalled();
    const id = beginMapNavigation(vi.fn(), '/architecture/');
    completeMapNavigation(old);
    expect(readMapNavigationPending()?.id).toBe(id);
    cancelMapNavigation(id);
    expect(readMapNavigationPending()).toBeNull();
  });

  it('reports a stalled navigation without pretending the map is ready', () => {
    beginMapNavigation(vi.fn(), '/mcp/');
    frame(); frame();
    vi.advanceTimersByTime(15_000);
    expect(readMapNavigationPending()).toMatchObject({ phase: 'stalled', from: '/mcp/' });
  });

  it('keeps a synchronous navigation error recoverable', () => {
    beginMapNavigation(() => { throw new Error('navigation rejected'); }, '/mcp/');
    frame(); frame();
    vi.advanceTimersByTime(COVER_MS);
    expect(readMapNavigationPending()?.phase).toBe('stalled');
  });

  it('focuses the canvas the navigation owed in the commit that lifts inert, and not a frame later', () => {
    const page = document.createElement('div');
    page.inert = true;
    const canvas = document.createElement('div');
    canvas.tabIndex = 0;
    canvas.dataset.surfaceRole = 'map-canvas';
    page.append(canvas);
    document.body.append(page);
    try {
      const id = beginMapNavigation(vi.fn(), '/mcp/', true);
      completeMapNavigation(id);
      expect(document.activeElement).not.toBe(canvas);
      page.inert = false;
      landMapNavigationFocus();
      expect(document.activeElement).toBe(canvas);
    } finally {
      page.remove();
    }
  });

  it('owes no focus once another navigation has begun', () => {
    const canvas = document.createElement('div');
    canvas.tabIndex = 0;
    canvas.dataset.surfaceRole = 'map-canvas';
    document.body.append(canvas);
    try {
      completeMapNavigation(beginMapNavigation(vi.fn(), '/mcp/', true));
      beginMapNavigation(vi.fn(), '/library/');
      landMapNavigationFocus();
      expect(document.activeElement).not.toBe(canvas);
    } finally {
      canvas.remove();
    }
  });

  it('knows the screen pressed just before Map, which may open during the wait, from a move made since', () => {
    window.history.replaceState(null, '', '/ko/agents/?focus=main');
    try {
      beginMapNavigation(vi.fn(), '/git/?view=log');
      const pending = readMapNavigationPending()!;
      expect(isBeforeMapPress(pending, '/git/')).toBe(true);
      expect(isBeforeMapPress(pending, '/agents/')).toBe(true);
      expect(isBeforeMapPress(pending, '/library/')).toBe(false);
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });
});
