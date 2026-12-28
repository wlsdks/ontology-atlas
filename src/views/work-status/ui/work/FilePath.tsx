import { cn } from '@/shared/lib/cn';

/** A file by its path, giving way in its folders, so the name stays whole as long as it fits. */
export function FilePath({ path, className }: { path: string; className?: string }) {
  const nameAt = path.lastIndexOf('/') + 1;
  return (
    <span className={cn('flex min-w-0 font-terminal text-code leading-code [font-variant-ligatures:none]', className)} title={path}>
      {nameAt > 0 ? <span className="min-w-0 shrink-[9999] truncate">{path.slice(0, nameAt)}</span> : null}
      <span className="min-w-0 truncate">{path.slice(nameAt)}</span>
    </span>
  );
}
