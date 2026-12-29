import { AppWindow, Laptop, Terminal } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { AppPicture, useAppIcon } from '@/shared/ui/app-icon/app-icon';

import { askProgramIcon } from '../overview/program-name';

const SIZES = { row: { box: 'size-5.5', glyph: 'size-4.5' }, large: { box: 'size-11', glyph: 'size-7' } } as const;

/** The icon of the app whose name stands beside it, else a plain sign: macOS, an app, or a command. */
export function HolderSign({ app, isMacos, size }: { app: string | null; isMacos: boolean; size: keyof typeof SIZES }) {
  const png = useAppIcon(isMacos ? null : app, askProgramIcon);
  const { box, glyph } = SIZES[size];
  const Glyph = isMacos ? Laptop : app === null ? Terminal : AppWindow;
  return (
    <span className={cn('grid flex-none place-items-center', box)}>
      {png === undefined ? null : png === null ? <Glyph aria-hidden className={glyph} /> : <AppPicture png={png} className={box} />}
    </span>
  );
}
