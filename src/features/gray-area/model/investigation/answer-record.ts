import type { RecordedAnalysis } from '@/shared/contract/vault';
import type { AnswerRecord } from '@/shared/lib/features/map-seat';

import { buildGrayAreaCandidates } from '../candidates';
import { buildGrayAreaInvestigation } from '../investigation';
import { parseInvestigationPacket } from '../investigation-record';
import type { GrayAreaSnapshot } from '../tauri-gray-area';
import { improvementRequest } from './improvement-request';

/** Under what the answer to `text` is kept; null unless `text` is word for word the request this evidence makes. */
export function answerRecordOf({ text, snapshot, projectUid, answer }: {
  text: string;
  snapshot: GrayAreaSnapshot;
  projectUid: string;
  /** The answer a request for the sentence to change rests on. */
  answer?: RecordedAnalysis;
}): AnswerRecord | null {
  const packet = parseInvestigationPacket(text);
  if (!packet || packet.projectUid !== projectUid) return null;
  const candidate = buildGrayAreaCandidates(snapshot).find((row) => row.id === packet.candidate.id);
  if (!candidate) return null;
  const asked = buildGrayAreaInvestigation(snapshot, candidate, { projectUid, explicit: true });
  if ((answer ? improvementRequest(asked, answer) : asked) !== text) return null;
  return { projectSlug: packet.basis.projectSlug, projectUid, targetSlugs: packet.nodes.map((node) => node.slug), sourceFingerprint: packet.basis.sourceFingerprint };
}
