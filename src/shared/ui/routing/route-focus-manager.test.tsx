import { act, fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { useLayoutEffect, useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { textOfAddress } from '@/shared/lib/navigation/app-address';
import {
  withRouteFocus,
  rememberRouteFocusIntent,
  RouteFocusManager,
} from './route-focus-manager';

const route = vi.hoisted(() => ({ pathname: '/ko/topology/', next: undefined as string | undefined, isOnItsWay: false, onResolved: [] as (() => void)[] }));

vi.mock('@/i18n/routing', () => ({
  routing: { locales: ['en', 'ko', 'ja', 'zh'] },
}));

// The router is the subject elsewhere; here the screen on show is whatever the test wrote to the address.
vi.mock('@/shared/lib/navigation/use-committed-address', () => ({
    useCommittedAddress: () => ({ pathname: route.pathname, searchString: window.location.search }),
    useCommittedSearchText: (key: string) => new URLSearchParams(window.location.search).get(key) ?? undefined,
}));

// The router's one write here is the marker's removal: it replaces the query in place, keeping the hash.
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({
    get latestLocation() {
      return { pathname: route.next ?? route.pathname, search: Object.fromEntries(new URLSearchParams(window.location.search)), state: { __TSR_key: route.isOnItsWay ? 'pressed' : 'shown' } };
    },
    state: { resolvedLocation: { state: { __TSR_key: 'shown' } } },
    subscribe: (_event: 'onResolved', heard: () => void) => {
      route.onResolved.push(heard);
      return () => void route.onResolved.splice(route.onResolved.indexOf(heard), 1);
    },
    navigate: ({ search }: { search: (previous: Record<string, string>) => Record<string, string> }) => {
      const next = new URLSearchParams(search(Object.fromEntries(new URLSearchParams(window.location.search)))).toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${next ? `?${next}` : ''}${window.location.hash}`);
    },
  }),
}));

function Surface({ title, withHeading = true }: { title: string; withHeading?: boolean }) {
  return (
    <main id="main" data-testid="main">
      {withHeading ? <h1>{title}</h1> : <p>{title}</p>}
    </main>
  );
}

function FocusOwnedSurface() {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    buttonRef.current?.focus();
  }, []);

  return (
    <main id="main">
      <h1>공방</h1>
      <button ref={buttonRef} type="button">
        선택 노드
      </button>
    </main>
  );
}

/** Runs a case whose claim is that focus stays: `pastArrival` goes past the settle window and the 2 s deadline. */
async function withArrivalTimers(check: (pastArrival: () => Promise<void>) => Promise<void>) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await check(() => act(async () => { await vi.advanceTimersByTimeAsync(2_500); }));
  } finally {
    vi.useRealTimers();
  }
}

describe('RouteFocusManager', () => {
  it('does not move focus on the initial surface mount', () => withArrivalTimers(async (pastArrival) => {
    route.pathname = '/ko/topology/';
    render(
      <>
        <RouteFocusManager />
        <Surface title="지도" />
      </>,
    );

    await pastArrival();
    expect(screen.getByRole('heading', { name: '지도' })).not.toHaveFocus();
  }));

  it('leaves the focus where the person writes, though the page put it there', () => withArrivalTimers(async (pastArrival) => {
    const page = (title: string) => (
      <>
        <RouteFocusManager />
        <Surface title={title} />
        <aside><textarea aria-label="메시지" /></aside>
      </>
    );
    route.pathname = '/ko/work/';
    const view = render(page('작업'));
    route.pathname = '/ko/topology/';
    view.rerender(page('지도'));
    const box = screen.getByRole('textbox', { name: '메시지' });
    act(() => box.focus());
    fireEvent.input(box, { target: { value: '이 저장소를' } });

    await pastArrival();
    expect(box).toHaveFocus();
  }));

  it('restores an explicit route intent after the persistent shell remounts', async () => {
    route.pathname = '/ko/topology/';
    rememberRouteFocusIntent('/docs/');
    route.pathname = '/ko/docs/';

    render(
      <>
        <RouteFocusManager />
        <Surface title="문서함" />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '문서함' })).toHaveFocus();
    });
  });

  it('matches the remembered surface under every routable locale prefix', async () => {
    route.pathname = '/ko/topology/';
    rememberRouteFocusIntent('/docs/');
    route.pathname = '/ja/docs/';

    render(
      <>
        <RouteFocusManager />
        <Surface title="docs" />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'docs' })).toHaveFocus();
    });
  });

  it('waits for a suspended destination surface before consuming its reading start', async () => {
    route.pathname = '/ko/topology/';
    rememberRouteFocusIntent('/docs/');
    route.pathname = '/ko/docs/';

    const view = render(<RouteFocusManager />);
    expect(document.activeElement).toBe(document.body);

    view.rerender(
      <>
        <RouteFocusManager />
        <Surface title="문서함" />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '문서함' })).toHaveFocus();
    });
  });

  it('clears a URL marker that arrives after the client navigation render', async () => {
    route.pathname = '/ko/docs/';
    rememberRouteFocusIntent('/docs/');
    render(<><RouteFocusManager /><div data-testid="late-destination" /></>);
    act(() => {
      window.history.replaceState({}, '', '/ko/docs/?intent=local&focus=main#evidence');
      screen.getByTestId('late-destination').innerHTML = '<main id="main"><h1>Documents</h1></main>';
    });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Documents' })).toHaveFocus());
    expect(window.location.search).toBe('?intent=local');
    expect(window.location.hash).toBe('#evidence');
  });

  it('leaves the address alone once a second press has named the next screen', async () => {
    route.pathname = '/ko/docs/';
    route.next = '/ko/topology/';
    try {
      window.history.replaceState({}, '', '/ko/topology/?focus=main');
      render(<><RouteFocusManager /><main id="main"><h1>Documents</h1></main></>);
      await waitFor(() => expect(screen.getByRole('heading', { name: 'Documents' })).toHaveFocus());
      expect(window.location.search).toBe('?focus=main');
    } finally {
      route.next = undefined;
    }
  });

  it('leaves the marker of a second press of the same door until the screen has read it', () => withArrivalTimers(async (pastArrival) => {
    route.pathname = '/ko/work-status/';
    window.history.replaceState(null, '', '/ko/work-status/?focus=main');
    route.isOnItsWay = true;
    try {
      render(<><RouteFocusManager /><main id="main"><h1>작업</h1></main></>);
      await pastArrival();
      expect(screen.getByRole('heading', { name: '작업' })).toHaveFocus();
      expect(window.location.search, 'the press is still on its way').toBe('?focus=main');
      route.isOnItsWay = false;
      for (const heard of [...route.onResolved]) heard();
      expect(window.location.search).toBe('');
      expect(route.onResolved, 'it waits no longer').toHaveLength(0);
    } finally {
      route.isOnItsWay = false;
      route.onResolved.length = 0;
    }
  }));

  it('survives a native navigation through a temporary URL focus marker', async () => {
    expect(textOfAddress(withRouteFocus({ to: '/$locale/docs/', search: { intent: 'local' } }))).toBe(
      '/docs/?intent=local&focus=main',
    );

    route.pathname = '/ko/docs/';
    window.history.replaceState({}, '', '/ko/docs/?focus=main');
    const view = render(<RouteFocusManager />);

    view.rerender(
      <>
        <RouteFocusManager />
        <Surface title="문서함" />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '문서함' })).toHaveFocus();
    });
    expect(window.location.search).not.toContain('focus=main');
  });

  /* `?focus=main` promises the landmark, not the editable name. */
  it('honours ?focus=main on a page whose h1 is the editable name', async () => {
    route.pathname = '/ko/project/storefront/';
    window.history.replaceState({}, '', '/ko/project/storefront/?focus=main');
    const view = render(<RouteFocusManager />);

    view.rerender(
      <>
        <RouteFocusManager />
        <main id="main" data-testid="main" tabIndex={-1}>
          <h1 role="button" tabIndex={0}>
            Online Store
          </h1>
        </main>
      </>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('main')).toHaveFocus();
    });
    expect(screen.getByRole('button', { name: 'Online Store' })).not.toHaveFocus();
  });

  it('waits for the destination surface to settle before consuming the URL marker', async () => {
    route.pathname = '/ko/docs/';
    window.history.replaceState({}, '', '/ko/docs/?focus=main');
    const view = render(
      <>
        <RouteFocusManager />
        <Surface key="loading" title="문서함 준비 중" />
      </>,
    );

    view.rerender(
      <>
        <RouteFocusManager />
        <Surface key="ready" title="문서함" />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '문서함' })).toHaveFocus();
    });
    expect(screen.queryByRole('heading', { name: '문서함 준비 중' })).not.toBeInTheDocument();
  });

  it('moves an orphaned client route transition to the new surface heading', async () => {
    route.pathname = '/ko/topology/';
    const view = render(
      <>
        <RouteFocusManager />
        <Surface title="지도" />
      </>,
    );

    route.pathname = '/ko/docs/';
    view.rerender(
      <>
        <RouteFocusManager />
        <Surface title="문서함" />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '문서함' })).toHaveFocus();
    });
    expect(screen.getByRole('heading', { name: '문서함' })).toHaveAttribute('tabindex', '-1');
  });

  /*
   * An `h1` edited in place (`role="button"`) is a control, not the title to announce, so
   * arrival focus goes to `#main` and the heading keeps its tabindex.
   */
  it('lands on the landmark rather than on a heading that is itself a control', async () => {
    route.pathname = '/ko/topology/';
    const view = render(
      <>
        <RouteFocusManager />
        <Surface title="지도" />
      </>,
    );

    route.pathname = '/ko/project/storefront/';
    view.rerender(
      <>
        <RouteFocusManager />
        <main id="main" data-testid="main" tabIndex={-1}>
          <h1 role="button" tabIndex={0}>
            Online Store
          </h1>
        </main>
      </>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('main')).toHaveFocus();
    });
    const name = screen.getByRole('button', { name: 'Online Store' });
    expect(name).not.toHaveFocus();
    // The focus pass must not rewrite its tabindex.
    expect(name).toHaveAttribute('tabindex', '0');
  });

  it('falls back to the main landmark when a surface has no h1', async () => {
    route.pathname = '/ko/topology/';
    const view = render(
      <>
        <RouteFocusManager />
        <Surface title="지도" />
      </>,
    );

    route.pathname = '/ko/custom/';
    view.rerender(
      <>
        <RouteFocusManager />
        <Surface title="제목 없는 화면" withHeading={false} />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('main')).toHaveFocus();
    });
  });

  it('uses the page h1 when a workbench header sits outside the main landmark', async () => {
    route.pathname = '/ko/topology/';
    const view = render(
      <>
        <RouteFocusManager />
        <Surface title="지도" />
      </>,
    );

    route.pathname = '/ko/docs/';
    view.rerender(
      <>
        <RouteFocusManager />
        <header>
          <h1>문서함</h1>
        </header>
        <main id="main">문서 내용</main>
      </>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '문서함' })).toHaveFocus();
    });
    expect(screen.getByRole('main')).not.toHaveFocus();
  });

  it('does not move focus for the same pathname or a locale-only change', () => withArrivalTimers(async (pastArrival) => {
    route.pathname = '/ko/docs/';
    const view = render(
      <>
        <RouteFocusManager />
        <Surface title="문서함" />
      </>,
    );

    view.rerender(
      <>
        <RouteFocusManager />
        <Surface title="문서함 query 변경" />
      </>,
    );
    await pastArrival();
    expect(screen.getByRole('heading', { name: '문서함 query 변경' })).not.toHaveFocus();

    route.pathname = '/en/docs/';
    view.rerender(
      <>
        <RouteFocusManager />
        <Surface title="Documents" />
      </>,
    );
    await pastArrival();
    expect(screen.getByRole('heading', { name: 'Documents' })).not.toHaveFocus();
  }));

  it('does not override focus already owned by the destination task', () => withArrivalTimers(async (pastArrival) => {
    route.pathname = '/ko/topology/';
    const view = render(
      <>
        <RouteFocusManager />
        <Surface title="지도" />
      </>,
    );

    route.pathname = '/ko/ontology/studio/';
    view.rerender(
      <>
        <RouteFocusManager />
        <FocusOwnedSurface />
      </>,
    );

    await pastArrival();
    expect(screen.getByRole('button', { name: '선택 노드' })).toHaveFocus();
    expect(screen.getByRole('heading', { name: '공방' })).not.toHaveFocus();
  }));

  it.each(['dialog', 'alertdialog'])('leaves focus in a modal %s that opened while the screen was arriving', (role) => withArrivalTimers(async (pastArrival) => {
    route.pathname = '/ko/topology/';
    const view = render(
      <>
        <RouteFocusManager />
        <Surface title="지도" />
      </>,
    );

    route.pathname = '/ko/ontology/studio/';
    view.rerender(
      <>
        <RouteFocusManager />
        <Surface title="공방" />
        <div role={role} aria-modal="true" aria-label="종료할까요?">
          <button type="button">계속 작업</button>
        </div>
      </>,
    );
    screen.getByRole('button', { name: '계속 작업' }).focus();

    await pastArrival();
    expect(screen.getByRole('button', { name: '계속 작업' })).toHaveFocus();
  }));

  // Focusing a loading placeholder drops focus to body when the real screen replaces it.
  it('waits past the loading placeholder and lands on the real destination', async () => {
    // Only the settle and deadline timers are faked, so the 120 ms settle window can be run
    // past on purpose.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      route.pathname = '/ko/topology/';
      const view = render(
        <>
          <RouteFocusManager />
          <Surface title="지도" />
        </>,
      );

      route.pathname = '/ko/ontology/studio/';
      view.rerender(
        <>
          <RouteFocusManager />
          <main id="main" data-route-loading="true" data-testid="loading-main">
            <p>화면을 불러오는 중이에요.</p>
          </main>
        </>,
      );

      // Well past the settle window, still inside the 2 s deadline.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(screen.getByTestId('loading-main')).not.toHaveFocus();

      view.rerender(
        <>
          <RouteFocusManager />
          <Surface title="공방" />
        </>,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(screen.getByRole('heading', { name: '공방' })).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves focus a person moved to a header control after arrival, before the DOM settled', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      route.pathname = '/';
      const view = render(
        <>
          <RouteFocusManager />
          <Surface title="시작" />
        </>,
      );

      route.pathname = '/ko/library/';
      const destination = (
        <>
          <RouteFocusManager />
          <header>
            <button type="button">사용 방법</button>
          </header>
          <main id="main">
            <h1 className="sr-only">자료실</h1>
          </main>
        </>
      );
      view.rerender(destination);
      act(() => {
        const door = screen.getByRole('button', { name: '사용 방법' });
        fireEvent.pointerDown(door);
        door.focus();
      });

      // Past the settle window and the 2 s deadline.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_500);
      });
      expect(screen.getByRole('button', { name: '사용 방법' })).toHaveFocus();
      expect(screen.getByRole('heading', { name: '자료실' })).not.toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it('still lands on the heading when the page itself moved focus outside main with no input from the person', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      route.pathname = '/';
      const view = render(
        <>
          <RouteFocusManager />
          <Surface title="시작" />
        </>,
      );

      route.pathname = '/ko/library/';
      const destination = (
        <>
          <RouteFocusManager />
          <header>
            <button type="button">사용 방법</button>
          </header>
          <main id="main">
            <h1 className="sr-only">자료실</h1>
          </main>
        </>
      );
      view.rerender(destination);
      act(() => screen.getByRole('button', { name: '사용 방법' }).focus());

      // Past the settle window and the 2 s deadline.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_500);
      });
      expect(screen.getByRole('heading', { name: '자료실' })).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  /*
   * A client navigation renders before the router writes the new address, so the first render of the
   * map can still read the marker of the page being left, then lose it on the next render.
   */
  it('still lands on the heading when the first render reads the marker of the page being left', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      route.pathname = '/ko/agents/';
      window.history.replaceState({}, '', '/ko/agents/?focus=main');
      const page = (title: string) => (
        <>
          <RouteFocusManager />
          <nav>
            <button type="button">에이전트 레일</button>
          </nav>
          <Surface title={title} />
        </>
      );
      const view = render(page('에이전트'));
      act(() => screen.getByRole('button', { name: '에이전트 레일' }).focus());

      route.pathname = '/ko/topology/';
      view.rerender(page('지도'));
      act(() => window.history.replaceState({}, '', '/ko/topology/'));
      // The shell renders again on the new address, as it does when the map wait ends.
      view.rerender(page('지도'));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_500);
      });
      expect(screen.getByRole('heading', { name: '지도' })).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });
});
