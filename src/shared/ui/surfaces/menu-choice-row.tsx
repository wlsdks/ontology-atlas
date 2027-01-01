import type { ReactNode } from 'react';
import { Check } from 'lucide-react';

import { menuRow } from './menu-surface';

/** A row of a menu that is on or off. */
export function MenuChoiceRow({ role, isOn, title, onPress, children }: { role: 'menuitemradio' | 'menuitemcheckbox'; isOn: boolean; title?: string; onPress: () => void; children: ReactNode }) {
  return (
    <button type="button" role={role} aria-checked={isOn} title={title} onClick={onPress} className={menuRow('app')}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {isOn ? <Check aria-hidden /> : null}
    </button>
  );
}
