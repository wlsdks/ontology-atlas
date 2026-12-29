import { useTranslations } from 'use-intl';

import type { OutsideProgram } from '@/shared/lib/work-status/tauri-work-status';

/** What a person calls the program: the plain word Rust gave it, else its own name. */
export function useProgramName(): (program: Pick<OutsideProgram, 'plain' | 'name'>) => string {
  const own = useTranslations('workStatus.load.plain');
  const t = useTranslations('workStatus.load.tool');
  return ({ plain, name }) => (plain === null ? name : plain === 'terminal' || plain === 'webPage' ? own(plain) : t(plain));
}
