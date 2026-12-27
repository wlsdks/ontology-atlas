import { useTranslations } from 'use-intl';

import { otherArgumentsOf, type PendingPermission, type ShownArgument, type ShownPart } from '@/features/agent-talk';

function Shown({ parts }: { parts: readonly ShownPart[] }) {
  const t = useTranslations('agentTalk.permission');
  return parts.map((part, index) => (part.kind === 'text' ? part.text : (
    <span key={index} data-shown-mark={part.kind} className="font-sans text-[color:var(--color-status-warning)]">
      {part.kind === 'unreadable' ? t('shown.unreadable') : t(`shown.${part.kind}`, { count: part.count })}
    </span>
  )));
}

/** What a request sends, each by its name and whole. */
export function PermissionArguments({ shown }: { shown: readonly ShownArgument[] }) {
  return shown.map(({ name, value }) => (
    <p
      key={name}
      data-testid="talk-permission-argument"
      className="whitespace-pre-wrap wrap-anywhere font-mono text-label leading-label text-[color:var(--color-text-primary)]"
    >
      <span className="text-[color:var(--color-text-secondary)]">{name}: </span>
      <Shown parts={value} />
    </p>
  ));
}

/** The command a request carries, whole, and under it whatever else it sends that can change what runs. */
export function PermissionCommand({ command, request }: { command: readonly ShownPart[]; request: PendingPermission['request'] }) {
  return (
    <>
      <p
        data-testid="talk-permission-command"
        className="whitespace-pre-wrap wrap-anywhere font-mono text-label leading-label text-[color:var(--color-text-primary)]"
      >
        <Shown parts={command} />
      </p>
      <PermissionArguments shown={otherArgumentsOf(request)} />
    </>
  );
}
