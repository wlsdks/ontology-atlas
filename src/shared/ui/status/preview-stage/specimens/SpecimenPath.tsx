import type { CSSProperties } from 'react';

import { cn } from '@/shared/lib/cn';

/** A sample file path in mono: its folders in secondary ink, its name in primary. */
export function SpecimenPath({ path, className, style }: { path: string; className?: string; style?: CSSProperties }) {
  const cut = path.lastIndexOf('/') + 1;
  return <span className={cn('preview-stage-path whitespace-pre font-mono text-body leading-body text-[color:var(--color-text-primary)]', className)} style={style}>
    <span className="text-[color:var(--color-text-secondary)]">{path.slice(0, cut)}</span>{path.slice(cut)}
  </span>;
}
