import { call } from '@/shared/lib/atlas-client/call';

/** Answered only for an app that the last reading told of. */
export const askProgramIcon = async (app: string): Promise<string | null> => {
  const reply = await call('work_status_app_icon', { app });
  return reply.kind === 'ok' ? reply.value.png : null;
};
