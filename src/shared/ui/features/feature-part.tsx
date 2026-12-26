import { Suspense, type ReactNode } from 'react';

import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { ErrorBoundary } from '@/shared/ui/fallbacks/error-boundary';

/** One listed feature's part in a place of the app: what it throws, and what still loads, stays inside it. */
export function FeaturePart({
  id,
  waiting = null,
  failed = () => null,
  resetKey,
  onFailed,
  children,
}: {
  id: string;
  waiting?: ReactNode;
  failed?: (retry: () => void) => ReactNode;
  /** Another one draws the part anew after a failure. */
  resetKey?: string;
  onFailed?: () => void;
  children: ReactNode;
}) {
  return (
    <ErrorBoundary
      resetKey={resetKey}
      onError={(error) => { reportWebviewError('render', error, `feature ${id}`); onFailed?.(); }}
      fallback={({ reset }) => failed(reset)}
    >
      <Suspense fallback={waiting}>{children}</Suspense>
    </ErrorBoundary>
  );
}
