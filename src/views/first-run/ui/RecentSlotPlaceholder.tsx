import type { ReactNode } from 'react';

/**
 * The open box on a first run: one line saying what will gather here, then `footer` (Browse) in the
 * place the recent list's footer row takes once there are folders. No empty rows stand in for
 * folders to come: they read as a load that never finishes. A window short for its text size drops
 * the line, so Browse and the example keep their place.
 */
export function RecentSlotPlaceholder({ footer, note }: { footer: ReactNode; note: string }) {
  return (
    <div data-testid="door-recent-slot" className="grid gap-1.5">
      <div className="flex min-h-13 items-center gap-3 px-3.5 [@container_door_(max-height:44rem)]:hidden">
        <span aria-hidden className="size-4 shrink-0 rounded-micro border-[1.5px] border-dashed border-[color:var(--color-text-quaternary)]" />
        <p className="min-w-0 break-keep text-label text-[color:var(--color-text-quaternary)]">{note}</p>
      </div>
      {footer}
    </div>
  );
}
