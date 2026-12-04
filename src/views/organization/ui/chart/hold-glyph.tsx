import { Database, KeyRound, Scale, Workflow } from 'lucide-react';

import type { ChartHold } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** One glyph per way of holding: a scale decides, a cylinder owns, a key opens access, a flow does. */
const HOLD_ICON = { decides: Scale, owns: Database, opensAccess: KeyRound, does: Workflow } as const;

export function HoldGlyph({ hold, size = 12, className }: { hold: ChartHold; size?: number; className?: string }) {
  const Icon = HOLD_ICON[hold];
  return <Icon size={size} strokeWidth={1.75} aria-hidden className={className ?? 'flex-none text-[color:var(--color-text-tertiary)]'} />;
}
