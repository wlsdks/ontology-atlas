/**
 * The `session/update`s two agents send for one `session/load`, in the order they send them, before
 * they answer it. Claude's were printed by its adapter's own replay function
 * (`toAcpNotifications` with `replay: true`, claude-agent-acp 0.117.1) from a made-up transcript.
 * Codex's were written from what `streamThreadHistory` and `createHistoryUpdates` build (codex-acp
 * 2.10.0). After the answer Claude sends its commands, and neither sends a line of the history.
 */
type Update = Record<string, unknown>;

const words = (sessionUpdate: string, text: string, messageId: string): Update =>
  ({ sessionUpdate, content: { type: 'text', text }, messageId });

const CONCEPTS = [{ type: 'text', text: '{"concepts":[{"slug":"capabilities/charge"}]}' }];

export const CLAUDE_HISTORY: readonly Update[] = [
  words('user_message_chunk', 'What takes money?', 'u-1'),
  words('agent_thought_chunk', 'Look at the map first.', 'msg_1'),
  {
    _meta: { claudeCode: { toolName: 'mcp__atlas-vault__get_concepts' } },
    toolCallId: 'toolu_1', sessionUpdate: 'tool_call', name: 'mcp__atlas-vault__get_concepts',
    rawInput: { slugs: ['capabilities/charge'] }, status: 'pending', title: 'atlas-vault: get_concepts', kind: 'other', content: [],
  },
  {
    _meta: { claudeCode: { toolName: 'mcp__atlas-vault__get_concepts' } },
    toolCallId: 'toolu_1', sessionUpdate: 'tool_call_update', status: 'completed', rawOutput: CONCEPTS,
    content: [{ type: 'content', content: CONCEPTS[0] }],
  },
  words('agent_message_chunk', 'A charge does.', 'msg_2'),
  words('user_message_chunk', 'Write it down.', 'u-3'),
  {
    _meta: { claudeCode: { toolName: 'Edit' } },
    toolCallId: 'toolu_2', sessionUpdate: 'tool_call', name: 'Edit',
    rawInput: { file_path: '/vault/capabilities/charge.md', old_string: 'a', new_string: 'b' },
    status: 'pending', title: 'Edit capabilities/charge.md', kind: 'edit',
    content: [{ type: 'diff', path: '/vault/capabilities/charge.md', oldText: 'a', newText: 'b' }],
    locations: [{ path: '/vault/capabilities/charge.md' }],
  },
  {
    _meta: { claudeCode: { toolName: 'Edit' } },
    toolCallId: 'toolu_2', sessionUpdate: 'tool_call_update', status: 'completed', rawOutput: 'The file was updated.',
  },
  words('agent_message_chunk', 'Written.', 'msg_4'),
  // The app closed while this call ran, so the transcript holds no end for it.
  {
    _meta: { claudeCode: { toolName: 'Bash' } },
    toolCallId: 'toolu_3', sessionUpdate: 'tool_call', name: 'Bash',
    rawInput: { command: 'pnpm test' }, status: 'pending', title: 'pnpm test', kind: 'execute', content: [],
  },
];

export const CLAUDE_AFTER_THE_ANSWER: Update = {
  sessionUpdate: 'available_commands_update',
  availableCommands: [{ name: 'compact', description: 'Shorten the conversation' }],
};

export const CODEX_HISTORY: readonly Update[] = [
  { sessionUpdate: 'session_info_update', title: 'What takes money?' },
  words('user_message_chunk', 'What takes money?', 'item-1'),
  words('agent_thought_chunk', 'Look at the map first.', 'item-2'),
  {
    toolCallId: 'item-3', sessionUpdate: 'tool_call', kind: 'execute', title: 'mcp.atlas-vault.get_concepts', status: 'completed',
    rawInput: { server: 'atlas-vault', tool: 'get_concepts', arguments: { slugs: ['capabilities/charge'] } },
    rawOutput: { result: { content: CONCEPTS }, error: null },
  },
  words('agent_message_chunk', 'I read the map.', 'item-4'),
  words('agent_message_chunk', 'A charge does.', 'item-5'),
  words('user_message_chunk', 'Run the tests.', 'item-6'),
  { toolCallId: 'item-7', sessionUpdate: 'tool_call', kind: 'execute', title: 'pnpm test', status: 'completed' },
  { toolCallId: 'item-7', sessionUpdate: 'tool_call_update', status: 'completed', rawOutput: { formatted_output: '12 passed', exit_code: 0 } },
  words('agent_message_chunk', 'They pass.', 'item-8'),
];
