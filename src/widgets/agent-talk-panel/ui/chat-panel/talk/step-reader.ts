import { createContext } from 'react';

import type { KeptDetail } from '@/shared/contract/task-asks';

/** Reads what a step was given and gave back, for the row that opens; `null` where the talk cannot. */
export const StepReader = createContext<((id: string) => Promise<KeptDetail | null>) | null>(null);
