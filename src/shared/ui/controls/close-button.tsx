import { forwardRef } from 'react';
import { Minus, X } from 'lucide-react';

import { cn } from '@/shared/lib/cn';

import { IconButton, type IconButtonProps } from './controls';
import { ICON_SIZE } from '../tokens/icon-size';

export const OVERLAY_CLOSE_BOX = 'size-[var(--overlay-close-size)]';

export const OVERLAY_CLOSE_ICON_SIZE = ICON_SIZE.md;

type CloseButtonProps = Omit<IconButtonProps, 'children' | 'size' | 'tone' | 'hoverInk' | 'hoverSurface'> & {
  /** What it closes stays at hand as something smaller, so the button shows a line, not a cross. */
  folds?: boolean;
};

export const CloseButton = forwardRef<HTMLButtonElement, CloseButtonProps>(({ className, folds = false, ...rest }, ref) => (
  <IconButton
    ref={ref}
    hoverInk="strong"
    hoverSurface="lift"
    className={cn(OVERLAY_CLOSE_BOX, className)}
    {...rest}
  >
    {folds ? <Minus size={OVERLAY_CLOSE_ICON_SIZE} aria-hidden /> : <X size={OVERLAY_CLOSE_ICON_SIZE} aria-hidden />}
  </IconButton>
));
CloseButton.displayName = 'CloseButton';
