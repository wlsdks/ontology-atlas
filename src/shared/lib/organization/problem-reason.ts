import type { OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/**
 * The message key that says a problem code in words, found by the whole code first and then by
 * the part before `:`; `missing-field:<key>` and `bad-date:<key>` take `{key}`.
 */
const REASON_KEY: Record<string, string> = {
  'kind-present': 'kindPresent',
  'unknown-type': 'unknownType',
  'wrong-folder': 'wrongFolder',
  'unknown-key': 'unknownKey',
  'missing-field': 'missingField',
  'claim-shape': 'claimShape',
  'section-order': 'sectionOrder',
  'unknown-claim-key': 'unknownClaimKey',
  'unknown-relation': 'unknownRelation',
  'claim-value': 'claimValue',
  'target-missing': 'targetMissing',
  'target-type': 'targetType',
  'bad-state': 'badState',
  'bad-date-value': 'badDateValue',
  'bad-basis': 'badBasis',
  'speaker-missing': 'speakerMissing',
  'speaker-unexpected': 'speakerUnexpected',
  'bad-date': 'badDate',
  'source-missing': 'sourceMissing',
  'quote-missing': 'quoteMissing',
  'quote-too-short': 'quoteTooShort',
  'quote-too-long': 'quoteTooLong',
  'quote-not-in-source': 'quoteNotInSource',
  'fact-without-name': 'factWithoutName',
  'name-not-on-fact': 'nameNotOnFact',
  'fact-too-long': 'factTooLong',
  'measure-not-on-goal': 'measureNotOnGoal',
  'measure-value': 'measureValue',
  'measure-without-name': 'measureWithoutName',
  'measure-too-long': 'measureTooLong',
  'measure-value-not-a-number': 'measureValueNotANumber',
  'unit-not-on-measure': 'unitNotOnMeasure',
  'sample-not-on-reading': 'sampleNotOnReading',
  'judged-not-on-target': 'judgedNotOnTarget',
  'bad-sample': 'badSample',
  'bad-date:judged': 'badJudged',
  'then-across-processes': 'thenAcrossProcesses',
  'then-with-own-process': 'thenWithOwnProcess',
  'part-of-ring': 'partOfRing',
  'then-to-itself': 'thenToItself',
  'part-of-itself': 'partOfItself',
  'if-not-on-then': 'ifNotOnThen',
  'bad-if': 'badIf',
  unreadable: 'unreadable',
  'ruling-changed': 'rulingChanged',
  'reading-changed': 'readingChanged',
  'mine-changed': 'mineChanged',
  'current-unreadable': 'currentUnreadable',
  'outside-organization': 'outsideOrganization',
  'deliverable-kind-key': 'deliverableKindKey',
};

export function problemReasonKey(code: string): `problems.${string}` {
  return `problems.${REASON_KEY[code] ?? REASON_KEY[code.split(':')[0] ?? ''] ?? 'other'}`;
}

/** Each reason records were set aside for, with how many, the most frequent first. */
export function problemReasonCounts(problems: readonly OrganizationProblem[]): { code: string; count: number }[] {
  const counts = new Map<string, { code: string; count: number }>();
  for (const { code } of problems) {
    // Codes that read as the same sentence are one reason.
    const said = `${problemReasonKey(code)}:${code.split(':')[1] ?? ''}`;
    const seen = counts.get(said);
    if (seen) seen.count += 1;
    else counts.set(said, { code, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}
