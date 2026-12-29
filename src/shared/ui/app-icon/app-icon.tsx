import { useEffect, useState } from 'react';

import { cn } from '@/shared/lib/cn';

/** By app: an icon does not change while Atlas runs, and the same app stands in many places. */
const icons = new Map<string, Promise<string | null>>();

/** No answer is not kept: the app may be known at the next ask. */
function iconOf(app: string, ask: (app: string) => Promise<string | null>): Promise<string | null> {
  const known = icons.get(app);
  if (known) return known;
  const asked = ask(app).then((png) => {
    if (png === null) icons.delete(app);
    return png;
  });
  icons.set(app, asked);
  return asked;
}

/** The icon of the app with this bundle identifier, asked once; `undefined` until it is answered, `null` where there is none. */
export function useAppIcon(app: string | null, ask: (app: string) => Promise<string | null>): string | null | undefined {
  const [read, setRead] = useState<{ app: string; png: string | null } | null>(null);
  useEffect(() => {
    if (app === null) return undefined;
    let isGone = false;
    void iconOf(app, ask).then((png) => {
      if (!isGone) setRead({ app, png });
    });
    return () => {
      isGone = true;
    };
  }, [app, ask]);
  if (app === null) return null;
  return read?.app === app ? read.png : undefined;
}

/** The app's name stands beside it or in its tooltip, so this says nothing. */
export const AppPicture = ({ png, className }: { png: string; className: string }) => (
  <img src={`data:image/png;base64,${png}`} alt="" draggable={false} className={cn('shrink-0', className)} />
);
