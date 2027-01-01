import { cn } from '@/shared/lib/cn';

interface Drag {
  draggedKey: string | null;
  offsetOf: (key: string) => number;
}

/** Where one of a line that is dragged along stands meanwhile (`useLineDrag`). */
export const shiftOf = ({ offsetOf }: Drag, key: string): { transform: string } | undefined => (offsetOf(key) === 0 ? undefined : { transform: `translateY(${offsetOf(key)}px)` });

/** The one in the hand lies over the others, which give way. */
export const draggedClass = ({ draggedKey }: Drag, key: string, raised = 'bg-[color:var(--color-raised)]'): string | undefined =>
  draggedKey === null ? undefined : draggedKey === key ? cn('relative z-1 cursor-grabbing', raised) : 'transition-transform duration-(--motion-fast) motion-reduce:transition-none';
