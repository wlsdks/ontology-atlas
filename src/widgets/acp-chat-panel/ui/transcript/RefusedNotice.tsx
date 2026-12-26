import { useTranslations } from 'use-intl';

import type { AcpRefusalReason } from '@/features/acp-session';
import { HIDDEN_OR_CONTROL_CHARACTER } from '@/shared/lib/agent-writes/hidden-character';
import { problemReasonKey } from '@/shared/lib/organization/problem-reason';

import { useProgramOfPanel } from '../chat-panel/talk/program-context';

/** The agent chose the name: a character that hides or reorders text would change what the line says. */
const shownName = (named: string) => named.split(HIDDEN_OR_CONTROL_CHARACTER).join('');

/** A call that Atlas's own check missed: it answered too late, or could not read what was asked. */
export function GuardNotice({ what, code }: { what: string; code: 'answer-may-not-have-arrived' | 'not-seen-by-the-guard' }) {
  const t = useTranslations('acpChat.talk.notice');
  const { name } = useProgramOfPanel();
  return t(code === 'answer-may-not-have-arrived' ? 'mayNotHaveArrived' : 'notSeen', { target: shownName(what), program: name });
}

export function FailureNotice({ reason }: { reason: string }) {
  return useTranslations('acpChat.talk.notice')('stepFailed', { reason: shownName(reason) });
}

/**
 * A write refused without a card: what it named and, when a rule of its own refused it, that rule in words. `written`
 * is one that went ahead and leaves something that does not fit.
 */
export function RefusedNotice({ what: named, because, written = false }: { what: string; because?: AcpRefusalReason; written?: boolean }) {
  const what = shownName(named);
  const t = useTranslations('acpChat');
  const tOrganization = useTranslations('organization');
  if (!because) return t('notice.autoRefused', { detail: what });
  const reasons = 'only' in because
    ? [t(because.only === 'organization' ? 'notice.onlyOrganization' : 'notice.onlyDeliverables')]
    : 'heldBack' in because
      ? [t(`talk.heldBack.${because.heldBack}`)]
      : because.problems.map(({ code }) => tOrganization(problemReasonKey(code), { key: code.split(':')[1] ?? '' }));
  return t(written ? 'talk.notice.written' : 'notice.autoRefusedFor', { detail: what, reason: [...new Set(reasons)].join(' · ') });
}
