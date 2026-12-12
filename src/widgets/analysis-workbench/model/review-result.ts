import { requestsAnalysisFindings } from '@/features/acp-session';
import { parseInvestigationPacket } from '@/features/gray-area';

export function isRecordedReviewRequest(requestText: string): boolean {
  return requestsAnalysisFindings(requestText) || parseInvestigationPacket(requestText) !== null;
}
