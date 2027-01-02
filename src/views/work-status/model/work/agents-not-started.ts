/** Why Atlas does not start an agent for the person. `notYet`: nobody has built it, and no term was found against it. */
export type NotStarted = 'termsMayForbid' | 'termsUnread' | 'signInIsItsOwn' | 'notYet';

/** By the id of the list of agents, as their terms stood on 2027-01-02. Rust starts none that it does not name itself. */
const BY_ITS_TERMS: Readonly<Record<string, { why: Exclude<NotStarted, 'notYet'>; terms: string }>> = {
  'mistral-vibe': { why: 'termsMayForbid', terms: 'https://legal.mistral.ai/terms/row-consumer-terms' },
  'factory-droid': { why: 'termsMayForbid', terms: 'https://factory.com/legal/terms-of-service' },
  cursor: { why: 'termsUnread', terms: 'https://cursor.com/terms-of-service' },
  'grok-build': { why: 'termsUnread', terms: 'https://x.ai/legal/terms-of-service' },
  gemini: { why: 'signInIsItsOwn', terms: 'https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md' },
};

export const whyNotStarted = (id: string): { why: NotStarted; terms: string | null } => BY_ITS_TERMS[id] ?? { why: 'notYet', terms: null };

export const NAMED_FOR_THEIR_TERMS: readonly string[] = Object.keys(BY_ITS_TERMS);
