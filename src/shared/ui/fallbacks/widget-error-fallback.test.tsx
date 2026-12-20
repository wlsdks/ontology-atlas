import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

const reportWebviewError = vi.hoisted(() => vi.fn());

vi.mock('@/shared/lib/failures/report-webview-error', () => ({
  reportWebviewError,
  sendWebviewErrorReport: vi.fn(),
}));

import { ErrorBoundary } from './error-boundary';
import { WidgetErrorFallback } from './widget-error-fallback';

function Exploding(): React.ReactElement {
  throw new Error('renderer lost its context');
}

function Boundary() {
  return (
    <ErrorBoundary
      fallback={({ error, reset }) => (
        <WidgetErrorFallback
          error={error}
          onReset={reset}
          title="The map could not be drawn."
          body="The rest of the screen still works."
          retryLabel="Try again"
        />
      )}
    >
      <Exploding />
    </ErrorBoundary>
  );
}

describe('WidgetErrorFallback', () => {
  afterEach(() => {
    cleanup();
    reportWebviewError.mockClear();
    vi.restoreAllMocks();
  });

  it('forwards the caught error to the app log as a render failure', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<Boundary />);

    expect(reportWebviewError).toHaveBeenCalledTimes(1);
    const [kind, error] = reportWebviewError.mock.calls[0];
    expect(kind).toBe('render');
    expect((error as Error).message).toBe('renderer lost its context');
  });
});
