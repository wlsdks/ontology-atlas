import { createFileRoute } from '@tanstack/react-router';

import { BootPictureRemover } from '@/app-providers/router/BootPictureRemover';
import { TypingProbePage } from '@/views/typing-probe';

/**
 * The terminal typing probe: a standalone page outside the language prefix and the workbench, so the
 * owner can open it in the app's own WebView with nothing else running beside it.
 */
export const Route = createFileRoute('/typing-probe')({ component: TypingProbeRoute });

function TypingProbeRoute() {
  return (
    <>
      <BootPictureRemover />
      <TypingProbePage />
    </>
  );
}
