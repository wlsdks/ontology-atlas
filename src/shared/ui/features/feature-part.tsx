import { Suspense, type ReactNode } from 'react';

import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { ErrorBoundary } from '@/shared/ui/fallbacks/error-boundary';

/** One listed feature's part in a place of the app: what it throws, and what still loads, stays inside it. */
export function FeaturePart({
  id,
  waiting = null,
  failed = () => null,
  children,
}: {
  id: string;
  waiting?: ReactNode;
  failed?: (retry: () => void) => ReactNode;
  children: ReactNode;
}) {
  return (
    <ErrorBoundary onError={(error) => reportWebviewError('render', error, `feature ${id}`)} fallback={({ reset }) => failed(reset)}>
      <Suspense fallback={waiting}>{children}</Suspense>
    </ErrorBoundary>
  );
}
