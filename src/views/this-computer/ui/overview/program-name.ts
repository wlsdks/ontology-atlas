import { useTranslations } from 'use-intl';

import { call } from '@/shared/lib/atlas-client/call';
import type { OutsideProgram } from '@/shared/lib/work-status/tauri-work-status';

/** What a person calls the program: the plain word Rust gave it, else its own name. */
export function useProgramName(): (program: Pick<OutsideProgram, 'plain' | 'name'>) => string {
  const own = useTranslations('thisComputer.plain');
  const t = useTranslations('workStatus.load.tool');
  return ({ plain, name }) => (plain === null ? name : plain === 'terminal' || plain === 'webPage' ? own(plain) : t(plain));
}

/** Answered only for an app that the last reading told of. */
export const askProgramIcon = async (app: string): Promise<string | null> => {
  const reply = await call('work_status_app_icon', { app });
  return reply.kind === 'ok' ? reply.value.png : null;
};
