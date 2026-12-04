/** The message key that says a problem code in words; `missing-field:<key>` and `bad-date:<key>` take `{key}`. */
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
  unreadable: 'unreadable',
};

export function problemReasonKey(code: string): `problems.${string}` {
  return `problems.${REASON_KEY[code.split(':')[0] ?? ''] ?? 'other'}`;
}
