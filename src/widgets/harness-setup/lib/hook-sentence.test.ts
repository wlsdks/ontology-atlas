import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import koHarness from '../../../../messages/ko/harness.json';

import { eventMoments, hookSentence, hookTarget, joinedMatcher, type MomentWords } from './hook-sentence';

const t = createTranslator({ locale: 'ko', messages: { harness: koHarness }, namespace: 'harness' });

function say(agent: string, event: string, matcher: string | null): string {
  const { key, values } = hookSentence(event, matcher);
  return (t as unknown as (key: string, values: Record<string, string>) => string)(`scopes.when.${key}`, { ...values, agent });
}

describe('hookTarget', () => {
  it('names a terminal command, a file edit, any tool, or the matcher itself', () => {
    expect(hookTarget('Bash')).toBe('bash');
    expect(hookTarget('Edit|Write|MultiEdit|NotebookEdit')).toBe('edit');
    expect(hookTarget('Write')).toBe('edit');
    expect(hookTarget('apply_patch')).toBe('edit');
    expect(hookTarget('*')).toBe('any');
    expect(hookTarget('')).toBe('any');
    expect(hookTarget(null)).toBe('any');
    expect(hookTarget('Bash|Edit')).toBe('bashEdit');
    expect(hookTarget('Bash|Read')).toBe('named');
    expect(hookTarget('exec_command')).toBe('bash');
    expect(hookTarget('functions.exec_command')).toBe('bash');
    expect(hookTarget('Bash|exec_command|functions.exec_command')).toBe('bash');
    expect(hookTarget('Edit|Write|MultiEdit|NotebookEdit|apply_patch|functions.apply_patch')).toBe('edit');
    expect(hookTarget('mcp__.*')).toBe('named');
  });
});

describe('hookSentence', () => {
  it('says a PreToolUse hook runs just before and can refuse', () => {
    expect(say('Claude Code', 'PreToolUse', 'Bash')).toBe(
      'Claude Code가 터미널 명령을 실행하기 직전에 돌아요. 이 스크립트가 거절하면 그 일은 실행되지 않아요.',
    );
    expect(say('Claude Code', 'PreToolUse', 'Edit|Write')).toBe(
      'Claude Code가 파일을 고치거나 쓰기 직전에 돌아요. 이 스크립트가 거절하면 그 일은 실행되지 않아요.',
    );
    expect(say('Codex', 'PreToolUse', '*')).toBe('Codex가 어떤 도구든 쓰기 직전에 돌아요. 이 스크립트가 거절하면 그 일은 실행되지 않아요.');
    expect(say('Claude Code', 'PreToolUse', 'Read')).toBe(
      'Claude Code가 Read 도구를 쓰기 직전에 돌아요. 이 스크립트가 거절하면 그 일은 실행되지 않아요.',
    );
  });

  it('says a PostToolUse hook runs right after and reports to the agent', () => {
    expect(say('Claude Code', 'PostToolUse', 'Bash')).toBe('Claude Code가 터미널 명령을 실행한 직후에 돌아요. 결과를 에이전트에게 알려 줘요.');
    expect(say('Claude Code', 'PostToolUse', 'Edit|Write|MultiEdit|NotebookEdit')).toBe(
      'Claude Code가 파일을 고치거나 쓴 직후에 돌아요. 결과를 에이전트에게 알려 줘요.',
    );
    expect(say('Codex', 'PostToolUse', null)).toBe('Codex가 어떤 도구든 쓴 직후에 돌아요. 결과를 에이전트에게 알려 줘요.');
    expect(say('Claude Code', 'PostToolUse', 'mcp__.*')).toBe('Claude Code가 mcp__.* 도구를 쓴 직후에 돌아요. 결과를 에이전트에게 알려 줘요.');
  });

  it('says Stop and SubagentStop hooks run when the work ends', () => {
    expect(say('Claude Code', 'Stop', null)).toBe('Claude Code가 답을 마칠 때 돌아요.');
    expect(say('Codex', 'Stop', null)).toBe('Codex가 답을 마칠 때 돌아요.');
    expect(say('Claude Code', 'SubagentStop', null)).toBe('하위 에이전트가 일을 마칠 때 돌아요.');
  });

  it('names any other event plainly', () => {
    expect(say('Claude Code', 'Notification', null)).toBe('Claude Code에서 Notification 이벤트가 일어날 때 돌아요.');
  });
});

describe('joinedMatcher', () => {
  it('joins the distinct matchers of one row, and any tool wins over a named one', () => {
    expect(joinedMatcher(['Bash', 'exec_command', 'functions.exec_command', 'Bash'])).toBe('Bash|exec_command|functions.exec_command');
    expect(joinedMatcher(['Bash', null])).toBeNull();
    expect(joinedMatcher(['Bash', '*'])).toBeNull();
    expect(joinedMatcher([])).toBeNull();
  });

  it('gives a Codex shell script repeated across its shell tools one short phrase', () => {
    const { key } = hookSentence('PreToolUse', joinedMatcher(['Bash', 'exec_command', 'functions.exec_command']));
    const say = t as unknown as (id: string, values: Record<string, string>) => string;
    expect(say(`scopes.whenShort.${key}`, { matcher: '', event: '' })).toBe('명령 실행 전');
  });

  it('words a row merged from a shell matcher and a file matcher in plain words, never as Bash|Edit', () => {
    const { key, values } = hookSentence('PreToolUse', joinedMatcher(['Bash', 'Edit']));
    const say = t as unknown as (id: string, values: Record<string, string>) => string;
    expect(say(`scopes.whenShort.${key}`, values)).toBe('명령 실행·파일 수정 전');
    expect(say(`scopes.when.${key}`, { ...values, agent: 'Claude Code' })).toBe(
      'Claude Code가 터미널 명령을 실행하거나 파일을 고치기 직전에 돌아요. 이 스크립트가 거절하면 그 일은 실행되지 않아요.',
    );
  });

  it('lists other named tools as a list, not as the matcher pattern', () => {
    const { key, values } = hookSentence('PreToolUse', joinedMatcher(['Bash', 'Read']));
    const say = t as unknown as (id: string, values: Record<string, string>) => string;
    expect(say(`scopes.whenShort.${key}`, values)).toBe('Bash, Read 사용 전');
  });

  it('marks an async hook in the list as one that cannot block', () => {
    const say = t as unknown as (id: string, values: Record<string, string>) => string;
    const { key, values } = hookSentence('PreToolUse', 'Bash', true);
    expect(say(`scopes.whenShort.${key}`, values)).toBe('명령 실행 전 · 막지 못함');
  });

  it('names the events that belong to no tool in words, not as the event', () => {
    const say = t as unknown as (id: string, values: Record<string, string>) => string;
    for (const event of ['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'PreCompact', 'Stop', 'SubagentStop']) {
      const { key, values } = hookSentence(event, null);
      expect(key, event).not.toBe('other');
      expect(say(`scopes.whenShort.${key}`, values), event).not.toContain(event);
    }
    expect(hookSentence('toString', null).key).toBe('other');
  });

  it('never says an async hook before a tool can stop it', () => {
    expect(hookSentence('PreToolUse', 'Bash', true).key).toBe('preAsync.bash');
    expect(hookSentence('PreToolUse', 'Bash').key).toBe('pre.bash');
    expect(hookSentence('PostToolUse', 'Bash', true).key).toBe('post.bash');
  });
});

describe('eventMoments', () => {
  const moments = (events: string) => eventMoments(events, t as unknown as MomentWords);

  it('says when a hook fires without claiming which tool, since its matcher was not read', () => {
    expect(moments('PreToolUse')).toBe('도구 사용 전');
    expect(moments('PostToolUse · Stop')).toBe('도구 사용 후 · 답을 마칠 때');
  });

  it('keeps the name of an event the page has no words for', () => {
    expect(moments('FileChanged')).toBe('FileChanged');
  });
});
