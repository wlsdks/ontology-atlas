import type { Ref } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { PlayState } from '../../lib/scene/scene-player';

const CONTROL = {
  ready: { icon: Play, label: 'play' },
  playing: { icon: Pause, label: 'pause' },
  resting: { icon: RotateCcw, label: 'replay' },
} as const satisfies Record<PlayState, unknown>;

interface PlayControlProps {
  state: PlayState;
  onPress: () => void;
  testId: string;
  /** The scene it controls is on its way out. */
  disabled?: boolean;
  /** What it says when it plays several pictures again. */
  again?: string;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

/** The one control of a moving picture: it stops it, goes on, or plays it again. */
export function PlayControl({ state, onPress, testId, disabled, again, className, ref }: PlayControlProps) {
  const t = useTranslations('download.files.opening');
  const { icon: Icon, label } = CONTROL[state];
  return (
    <Button ref={ref} variant="ghost" size="sm" className={className} data-testid={testId} disabled={disabled} onClick={onPress}>
      <Icon size={ICON_SIZE.sm} aria-hidden />
      {state === 'resting' && again ? again : t(label)}
    </Button>
  );
}
