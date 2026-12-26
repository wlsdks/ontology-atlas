const MAP_CONVERSATION_KEY_PREFIX = 'map:';

/** The key under which the map's own conversation with a tool is kept. */
export const mapConversationKey = (vaultRoot: string, runtimeId: string) => `${MAP_CONVERSATION_KEY_PREFIX}${vaultRoot}:${runtimeId}`;

/** Only that one maps the rest of the code. */
export const isMapConversation = (key: string) => key.startsWith(MAP_CONVERSATION_KEY_PREFIX);
