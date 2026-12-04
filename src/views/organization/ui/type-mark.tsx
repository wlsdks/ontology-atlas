import { Armchair, Building2, Database, Handshake, Scale, Target, Workflow } from 'lucide-react';

import type { OrganizationType } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** One glyph per document type; the type's name always stands beside it. */
const TYPE_ICON = {
  unit: Building2,
  role: Armchair,
  system: Database,
  work: Workflow,
  decision: Scale,
  commitment: Handshake,
  goal: Target,
} as const;

export function TypeGlyph({ type, size = 12 }: { type: OrganizationType; size?: number }) {
  const Icon = TYPE_ICON[type] ?? Building2;
  return <Icon size={size} strokeWidth={1.75} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />;
}
