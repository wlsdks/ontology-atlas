import type { ReactNode } from 'react';

import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { cn } from '@/shared/lib/cn';
import { Button, Surface } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { GitHookRow } from '../../model/checks-path/checks-path-types';
import { CopyButton } from './CopyButton';

type Say = (key: string, values?: Record<string, string | number>) => string;

function AskPush({ onAsk, say }: { onAsk: () => void; say: Say }) {
  return (
    <Button variant="outline" size="sm" data-testid="checks-stage-ask" onClick={onAsk} className="h-auto min-h-8 max-w-full py-1 text-left whitespace-normal">
      <AtlasIcon name="agents" size={ICON_SIZE.md} />
      {say('checks.path.askPush')}
    </Button>
  );
}

/** The hook file behind a stage, by its path; pressed, when Git runs it and what can be done with it. */
function HookFile({ hook, onAsk, say }: { hook: GitHookRow; onAsk: (() => void) | null; say: Say }) {
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  return (
    <div ref={ref} className="relative min-w-0 shrink-0">
      <Button
        variant="outline"
        size="md"
        data-testid="checks-hook-file"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="h-8 px-3 font-mono text-code font-normal"
      >
        {hook.path}
      </Button>
      <Surface
        {...transientSurface('anchored')}
        open={open}
        origin="top right"
        role="group"
        aria-label={hook.path}
        data-testid="checks-hook-popover"
        className={cn('absolute top-[calc(100%+8px)] right-0 z-30 w-80 max-w-[calc(100cqw-5rem)] @max-fold/page:right-auto @max-fold/page:left-0', menuSurface('raised'), 'flex flex-col gap-3 p-4')}
      >
        <p className="text-pretty text-body text-[color:var(--color-text-secondary)]">{say('checks.path.hooksFolder', { folder: hook.folder })}</p>
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton lines={[hook.path]} label={say('loop.copyPath')} say={say} testId="checks-copy-path" />
          {onAsk ? <AskPush onAsk={onAsk} say={say} /> : null}
        </div>
      </Surface>
    </div>
  );
}

/** A stage's name and, in plain words, what happens there; at the right the hook file that makes it happen. */
export function StageHead({ id, name, happens, aside, hook, onAsk, say }: {
  id: string;
  name: string;
  happens: ReactNode;
  /** What the tab's tool filter does not narrow, said beside the name. */
  aside: string | null;
  hook: GitHookRow | null;
  /** Drafts the question about what this stage misses; null hides it. */
  onAsk: (() => void) | null;
  say: Say;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-80">
        <div className="flex items-baseline gap-2.5">
          <h3 id={id} className="text-question font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{name}</h3>
          {aside ? <span className="text-body text-[color:var(--color-text-tertiary)]">{aside}</span> : null}
        </div>
        <p data-checks-happens className="mt-1 text-pretty text-body-lg text-[color:var(--color-text-secondary)]">{happens}</p>
      </div>
      {hook ? <HookFile hook={hook} onAsk={onAsk} say={say} /> : onAsk ? <AskPush onAsk={onAsk} say={say} /> : null}
    </div>
  );
}
