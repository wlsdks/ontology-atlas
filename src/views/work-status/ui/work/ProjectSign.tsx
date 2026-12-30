import { cn } from '@/shared/lib/cn';

import { useProjectPicture } from './project-picture';

const SIZES = { xs: 'size-2.75', sm: 'size-5 text-label leading-label', md: 'size-7 text-body leading-body' };

/** A project's own icon, else the first letter of its name, which stands beside it; `xs` is one of several in a folder, too small for a letter. */
export function ProjectSign({ path, name, size = 'md' }: { path: string; name: string; size?: keyof typeof SIZES }) {
  const picture = useProjectPicture(path);
  const ground = picture?.ground ?? 'dark';
  return (
    <span aria-hidden data-testid="project-sign" data-ground={picture?.ground} className={cn('grid flex-none place-items-center overflow-hidden rounded-chip font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]', SIZES[size], ground === 'dark' && 'bg-[color:var(--color-overlay-3)]', ground === 'light' && 'bg-[color:var(--color-text-primary)]')}>
      {picture ? <img src={picture.url} alt="" draggable={false} className={cn('object-contain', ground === 'fills' ? 'size-full' : 'size-3/4')} /> : size === 'xs' ? null : [...name][0]?.toUpperCase()}
    </span>
  );
}
