import type { ConnectorWriteResult } from '@/shared/lib/connectors/connector-store';

export type AddFailureReason = 'noFolder' | 'malformed' | 'newer' | 'writeFailed' | 'secret';

export function addFailureReason(result: ConnectorWriteResult | null): AddFailureReason | null {
  if (result === null) return 'noFolder';
  switch (result.status) {
    case 'saved':
      return null;
    case 'blocked_unavailable':
    case 'blocked_malformed':
      return 'malformed';
    case 'blocked_newer':
      return 'newer';
    case 'blocked_secret':
      return 'secret';
    default:
      return 'writeFailed';
  }
}
