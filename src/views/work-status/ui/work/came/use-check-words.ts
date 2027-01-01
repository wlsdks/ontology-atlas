import { useTranslations } from 'use-intl';

import type { CheckKind } from '@/shared/contract/task-asks';

import type { RowChecks, SeenCheck } from './checks-seen';

const nameOfFile = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** What is said of one check, in the card and in the task's row. */
export function useCheckWords() {
  const t = useTranslations('workStatus.startWork.came.checks');
  const kind = (of: CheckKind) => t(`kind.${of}`);
  const first = (of: CheckKind) => t(`first.${of}`);
  const outdated = ({ kind: of, run, changedAfter: files }: SeenCheck) => {
    const began = run.outcome.kind === 'failed' ? 'outdatedFailed' : 'outdated';
    if (files.length === 0) return t(`${began}.uncounted`, { kind: kind(of), first: first(of) });
    if (files.length === 1) return t(`${began}.one`, { kind: kind(of), first: first(of), file: nameOfFile(files[0]!) });
    return t(`${began}.many`, { kind: kind(of), first: first(of), count: files.length });
  };
  const failed = ({ kind: of, run: { outcome } }: SeenCheck) => {
    const tests = outcome.kind === 'failed' ? outcome.tests : null;
    return tests === null ? t('failed', { first: first(of) }) : t(`failedCount.${of}`, { count: tests });
  };
  return {
    kind,
    of: (check: SeenCheck): string => {
      switch (check.stands) {
        case 'failed': return failed(check);
        case 'outdated': return outdated(check);
        case 'ran-none': return t(`failedCount.none`, { kind: kind(check.kind) });
        case 'not-known': return t('notKnown', { first: first(check.kind) });
        case 'passed': return t('passed', { names: first(check.kind) });
      }
    },
    /** Of one that passed, with how many tests it told. */
    opened: ({ kind: of, run: { outcome } }: SeenCheck) => (outcome.kind === 'passed' && outcome.tests !== null ? t('passedCount', { first: first(of), count: outcome.tests }) : first(of)),
    passed: (checks: readonly SeenCheck[]) => t('passed', { names: checks.map(({ kind: of }, index) => (index === 0 ? first(of) : kind(of))).join(t('join')) }),
    names: (checks: readonly SeenCheck[]) => checks.map(({ kind: of }) => kind(of)).join(t('join')),
    row: ({ stands, rows }: RowChecks): string => {
      const [only, other] = rows;
      if (other === undefined) return stands === 'failed' ? failed(only!) : outdated(only!);
      return t(stands === 'failed' ? 'row.failedMany' : 'row.outdatedMany', { count: rows.length });
    },
  };
}
