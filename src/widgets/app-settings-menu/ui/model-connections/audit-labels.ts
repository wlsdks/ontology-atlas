import type { useTranslations } from 'use-intl';
import type { SentEnded, SentPurpose, SentWhat } from '@/shared/contract/vault';

type AuditTranslate = ReturnType<typeof useTranslations<'agents.models'>>;

export function auditPurposeLabel(purpose: SentPurpose, t: AuditTranslate): string {
  switch (purpose) {
    case 'verify':
      return t('auditPurposeVerify');
    case 'judgment':
      return t('auditPurposeJudgment');
    case 'embed-build':
      return t('auditPurposeEmbedBuild');
    case 'embed-query':
      return t('auditPurposeEmbedQuery');
    case 'model-download':
      return t('auditPurposeModelDownload');
    case 'ask':
      return t('auditPurposeAsk');
    case 'unknown':
      return t('auditPurposeUnknown');
  }
}

export function auditScopeLabel(what: SentWhat, t: AuditTranslate): string {
  switch (what.kind) {
    case 'passages':
      return t('auditScopePassages', { passages: what.passages, chars: what.chars });
    case 'download':
      return t('auditScopeDownload', { model: what.model });
    case 'question':
      return t('auditScopeQuestion', { chars: what.chars });
    case 'pasted':
      return t('auditScopePasted', { chars: what.chars });
    case 'vault':
      return t('auditScope', { chars: what.chars });
    case 'unknown':
      return t('auditScopeUnknown');
  }
}

export function auditEndLabel(ended: SentEnded, t: AuditTranslate): string {
  switch (ended) {
    case 'ok':
      return t('auditOutcomeOk');
    case 'denied':
      return t('auditOutcomeDenied');
    case 'error':
      return t('auditOutcomeError');
    case 'not-sent':
      return t('auditOutcomeNotSent');
    case 'open':
      return t('auditOutcomeOpen');
    case 'unknown':
      return t('auditOutcomeUnknown');
  }
}

/** When a request left: `MM.DD HH:mm` in the local timezone. */
export function formatAuditTime(at: string): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
