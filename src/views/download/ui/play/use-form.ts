import { useMediaQuery } from '@/shared/lib/use-media-query';
import type { Form } from '../../lib/play/moments';

/** The same two folds as the first picture's sources and `play.module.css`. */
export const NARROW = '(width < 1100px)';
export const LOW = '(height < 980px)';

export function useForm(): Form {
  const isNarrow = useMediaQuery(NARROW);
  const isLow = useMediaQuery(LOW);
  return isNarrow ? 'phone' : isLow ? 'low' : 'wide';
}
