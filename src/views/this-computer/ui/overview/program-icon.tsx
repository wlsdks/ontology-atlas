import { AppWindow, Terminal } from 'lucide-react';

import { call } from '@/shared/lib/atlas-client/call';
import type { OutsideProgram } from '@/shared/lib/work-status/tauri-work-status';
import { AppPicture, useAppIcon } from '@/shared/ui/app-icon/app-icon';

/** Answered only for an app that the last reading told of. */
export const askProgramIcon = async (app: string): Promise<string | null> => {
  const reply = await call('work_status_app_icon', { app });
  return reply.kind === 'ok' ? reply.value.png : null;
};

/** The app's own icon, or a neutral sign where macOS gives none. */
export function ProgramIcon({ program }: { program: OutsideProgram }) {
  const png = useAppIcon(program.app, askProgramIcon);
  if (png === undefined) return null;
  if (png !== null) return <AppPicture png={png} className="size-5.5" />;
  const Drawn = program.app !== null || program.plain === 'webPage' ? AppWindow : Terminal;
  return <span className="grid size-5.5 place-items-center rounded-chip bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-tertiary)]"><Drawn aria-hidden className="size-3.5" /></span>;
}
