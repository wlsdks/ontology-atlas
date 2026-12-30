import { AppWindow, Laptop, Terminal } from 'lucide-react';

import { AppPicture, useAppIcon } from '@/shared/ui/app-icon/app-icon';

import { askProgramIcon } from '../overview/program-icon';

/** The icon of the app whose name stands beside it, else a plain sign: macOS, an app, or a command. */
export function HolderSign({ app, isMacos }: { app: string | null; isMacos: boolean }) {
  const png = useAppIcon(isMacos ? null : app, askProgramIcon);
  const Glyph = isMacos ? Laptop : app === null ? Terminal : AppWindow;
  return (
    <span className="grid size-5 flex-none place-items-center text-[color:var(--color-text-tertiary)]">
      {png === undefined ? null : png === null ? <Glyph aria-hidden className="size-4" /> : <AppPicture png={png} className="size-5" />}
    </span>
  );
}
