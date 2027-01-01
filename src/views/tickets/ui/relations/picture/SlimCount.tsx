import { useTranslations } from 'use-intl';

import type { PictureLayout } from '../../../model/relations/picture/layout';
import { RIGHT_ROOM_PX, STRIP_ROOM_PX } from '../../../model/relations/picture/measures';
import { NOW_ABOVE_PX } from './Ruler';
import { LABEL_OF_BODY, type PictureType } from './use-picture-type';

interface SlimCountProps {
  layout: PictureLayout;
  type: PictureType;
  windowPx: { width: number; height: number };
  hasStrip: boolean;
}

/** Over the slim tickets, on the row of now: what they are, and how many of them the window shows while that row is in it. */
export function SlimCount({ layout: { slimX, nowPx, tickets }, type: { scale, measure }, windowPx, hasStrip }: SlimCountProps) {
  const t = useTranslations('tickets.relations.picture');
  const count = tickets.filter(({ form, y }) => form === 'slim' && y * scale < windowPx.height).length;
  if (slimX === null || count === 0) return null;
  const says = t('slim', { n: count });
  const roomPx = windowPx.width / scale - RIGHT_ROOM_PX - (hasStrip ? STRIP_ROOM_PX : 0) - slimX;
  if (measure(says) * LABEL_OF_BODY > roomPx) return null;
  return <span aria-hidden data-testid="tickets-slim-count" className="absolute whitespace-nowrap text-label tabular-nums text-[color:var(--color-text-quaternary)]" style={{ left: slimX, top: nowPx - NOW_ABOVE_PX }}>{says}</span>;
}
