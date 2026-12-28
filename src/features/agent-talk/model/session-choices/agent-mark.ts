import { AGENT_CLIENTS } from '@/entities/vault-session';

/** The maker's mark of an agent, by its bundled address. */
export const markOfRuntime = (runtimeId: string): string | null => AGENT_CLIENTS.find(({ icon }) => icon === `/acp-icons/${runtimeId}.svg`)?.icon ?? null;
