import type { Card } from '@/shared/contract/conversations';

import { asPlainRecord, asRecord } from '../adapter-json';
import { atlasToolMode } from '../permissions/atlas-tool-policy';
import { toPermissionRequest, type AcpPermissionRequest } from '../permissions/permission-request';

/**
 * A card as the panel draws it, with the arguments that were judged: they are what an allow is for,
 * whatever the call says by now. `atlasServer` is the name this session gives the Atlas server.
 */
export function shownRequest(card: Card, atlasServer: string | null): AcpPermissionRequest {
  const params = asRecord(card.request);
  const toolCall = asRecord(params.toolCall);
  const judged = asPlainRecord(card.arguments);
  const request = toPermissionRequest(
    judged ? { ...params, toolCall: { ...toolCall, rawInput: judged } } : params,
    card.toldTool && { ...card.toldTool, arguments: judged ?? {} },
    card.id,
  );
  const isOntologyWrite = atlasServer !== null && atlasToolMode(request.toolName, atlasServer) === 'write';
  return isOntologyWrite ? { ...request, reviewKind: 'ontology-write' } : request;
}
