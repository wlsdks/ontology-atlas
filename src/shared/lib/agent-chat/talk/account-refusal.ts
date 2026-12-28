/** Whether a conversation was refused for its account, which the person looks at in Agents. `code` is that of the refusal. */
export const isOfTheAccount = (code: string): boolean => code.startsWith('talk-open-account-');
