/**
 * What Claude's agent sends when a command it left in the background ends and it goes on by itself,
 * with no prompt open. Recorded on the wire from claude-agent-acp 0.119.2 with Claude Code 2.1.358
 * against a scripted model, in this order; `at` is milliseconds from the prompt. The session, tool
 * and task ids, the paths and the words are made up, and lines nothing reads are left out.
 *
 * The agent's `idle` follows the answer to the prompt. When the command ends, the agent is `running`
 * four seconds before its first word. One that ends inside a turn is told by neither: the prompt is
 * answered, and the agent goes straight on until its next `idle`.
 */
export interface RecordedLine {
  at: number;
  /** A notification, or `answers` for the answer to the prompt. */
  line: Record<string, unknown> | { answers: 'end_turn' | 'cancelled' };
}

const SESSION = 's-1';
const update = (body: Record<string, unknown>) =>
  ({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: SESSION, update: body } });
const told = (message: Record<string, unknown>) =>
  ({ jsonrpc: '2.0', method: '_claude/sdkMessage', params: { sessionId: SESSION, message: { type: 'system', session_id: SESSION, ...message } } });

const state = (value: 'running' | 'idle') => told({ subtype: 'session_state_changed', state: value });
const background = (...commands: string[]) => told({
  subtype: 'background_tasks_changed',
  tasks: commands.map((command) => ({ task_id: `task-${command}`, run_id: 'run-1', task_type: 'local_bash', description: command, start_time: 1_798_123_050_398 })),
});
const words = (text: string, messageId: string) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text }, messageId });
const spent = (amount: number, kind: 'human' | 'task-notification') => update({
  sessionUpdate: 'usage_update', used: 1240, size: 1_000_000, cost: { amount, currency: 'USD' }, _meta: { '_claude/origin': { kind } },
});
const BASH = { claudeCode: { toolName: 'Bash' } };

/** The prompt's own turn, to the agent's rest: it starts the command and says that it will report. */
export const LEAVES_A_COMMAND: readonly RecordedLine[] = [
  { at: 12, line: state('running') },
  { at: 1073, line: update({ sessionUpdate: 'tool_call', _meta: BASH, toolCallId: 'toolu_1', name: 'Bash', rawInput: {}, status: 'pending', title: 'Terminal', kind: 'execute', content: [] }) },
  { at: 1073, line: update({ sessionUpdate: 'tool_call_update', _meta: BASH, toolCallId: 'toolu_1', rawInput: { command: 'pnpm test --watch=false', description: 'Watch', run_in_background: true }, title: 'pnpm test --watch=false', kind: 'execute' }) },
  { at: 1124, line: background('Watch') },
  { at: 1124, line: update({ sessionUpdate: 'tool_call_update', _meta: BASH, toolCallId: 'toolu_1', status: 'completed', rawOutput: 'Command running in background with ID: task-Watch.' }) },
  { at: 1124, line: words('The tests run. I will report when they end.', 'msg_1') },
  { at: 1229, line: spent(0.0224, 'human') },
  { at: 1229, line: { answers: 'end_turn' } },
  { at: 1229, line: state('idle') },
];

/** The command ends. All of it arrives at once, and then nothing for four seconds. */
export const COMMAND_ENDS: readonly RecordedLine[] = [
  { at: 7128, line: background() },
  { at: 7128, line: state('running') },
];

export const REPORTS: readonly RecordedLine[] = [
  { at: 11_131, line: update({ sessionUpdate: 'tool_call', _meta: { claudeCode: { toolName: 'Read' } }, toolCallId: 'toolu_2', name: 'Read', rawInput: {}, status: 'pending', title: 'Read File', kind: 'read', locations: [], content: [] }) },
  { at: 11_186, line: update({ sessionUpdate: 'tool_call_update', _meta: { claudeCode: { toolName: 'Read' } }, toolCallId: 'toolu_2', status: 'completed', rawOutput: '1\tok' }) },
  { at: 13_173, line: words('The tests ended. ', 'msg_2') },
  { at: 13_373, line: words('All of them pass.', 'msg_2') },
];

export const REPORT_OVER: readonly RecordedLine[] = [
  { at: 13_577, line: spent(0.0392, 'task-notification') },
  { at: 13_577, line: state('idle') },
];

/** Stop during the report, 55 ms after `session/cancel`: the same words as its own end. */
export const REPORT_STOPPED = REPORT_OVER;

/** The command ended while the answer was written: the prompt is answered, and no `idle` comes. */
export const ENDS_INSIDE_THE_ANSWER: readonly RecordedLine[] = [
  { at: 12, line: state('running') },
  { at: 1097, line: background('Watch') },
  { at: 1300, line: words('This answer goes on after the tests have ended.', 'msg_1') },
  { at: 3155, line: background() },
  { at: 6670, line: spent(0.0224, 'human') },
  { at: 6671, line: { answers: 'end_turn' } },
];

/** Three seconds later. */
export const REPORTS_AT_ONCE: readonly RecordedLine[] = [
  { at: 9_600, line: words('The tests ended during my answer.', 'msg_2') },
  { at: 9_728, line: spent(0.0336, 'task-notification') },
  { at: 9_728, line: state('idle') },
];
