/** The key the app keeps a folder's Library conversation with one tool under. */
export const libraryConversationKey = (vaultRoot: string, runtimeId: string) => `library:${vaultRoot}:${runtimeId}`;
