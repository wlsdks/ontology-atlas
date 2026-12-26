import { requestsAnalysisFindings } from '@/features/acp-session';
import { FEATURES } from '@/features/listed';

/** Whether the answer to a request sent in the map's conversation is kept as a review: it asks for findings, or a listed feature made it. */
export const isKeptRequest = (text: string): boolean =>
  requestsAnalysisFindings(text) || FEATURES.some(({ map }) => map?.keepsAnswerTo?.(text));
