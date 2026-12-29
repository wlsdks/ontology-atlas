import { visibleLines } from '@/shared/lib/agent-request/visible-text';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { Button } from '@/shared/ui';

type Say = (key: string, values?: Record<string, string | number>) => string;

/** Copies `lines` one a line, each without the characters a reader cannot see. */
export function CopyButton({ lines, label, say, testId }: { lines: readonly string[]; label: string; say: Say; testId: string }) {
  const { state, copy } = useCopyFeedback();
  return (
    <Button variant="outline" size="xs" data-testid={testId} onClick={() => void copy(visibleLines(lines))} className="shrink-0">
      {state === 'copied' ? say('loop.copied') : state === 'failed' ? say('loop.copyFailed') : label}
    </Button>
  );
}
