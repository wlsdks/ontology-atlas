#!/usr/bin/env node
// Subject-shape, session-link and language checks for `.githooks/commit-msg`. They live in this
// file so
// `scripts/harness/claude-hooks.test.mjs` can call the decision directly instead of
// spawning a shell, and so the pattern sits beside its tests.
//
// The character classes cover Hangul, kana and Han, the scripts the agent-language check in
// `src/entities/agent-files/model/agent-files.ts` flags. Emoji, accented Latin and typographic dashes stay legal
// — the gate is about the language a reader must know, not ASCII purity.

import { readFileSync } from 'node:fs';

// Includes Jamo blocks and halfwidth Kana/Hangul, matching the markdown-language HANGUL class.
const NON_ENGLISH_SCRIPT_RE =
  /[\u1100-\u11FF\u3040-\u30FF\u3130-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFAFF\uFF65-\uFFDC]/u;

// A merge, revert, squash or fixup subject is generated from text that already
// exists. Blocking it would force someone to edit history they did not write.
export const GENERATED_SUBJECT = /^(Merge |Revert |squash! |fixup! |amend! )/;

/**
 * The prefix list. This hook owns it; `.claude/rules/git.md` points here. An optional `(scope)` is
 * allowed; no other prefix is.
 */
const ALLOWED_PREFIXES = [
  'feat',
  'fix',
  'docs',
  'refactor',
  'chore',
  'test',
  'style',
  'perf',
  'design',
];
const SUBJECT_SHAPE = new RegExp(`^(?:${ALLOWED_PREFIXES.join('|')})(?:\\([^()\\s]+\\))?: \\S`);

/** A line that leads to an agent's session, which only its owner can open. */
const SESSION_LINK = /^\s*Claude-Session:|https:\/\/claude\.ai\/code\/session_/i;

export function checkCommitMessage(raw) {
  const meaningful = raw.split('\n').filter((line) => !line.startsWith('#'));
  const text = meaningful.join('\n').trim();
  if (text === '') return { ok: true, reason: 'empty' };
  if (GENERATED_SUBJECT.test(text)) return { ok: true, reason: 'generated' };

  const subject = text.split('\n')[0];
  if (!SUBJECT_SHAPE.test(subject)) return { ok: false, reason: 'shape', subject };

  const sessionLink = meaningful.find((line) => SESSION_LINK.test(line));
  if (sessionLink) return { ok: false, reason: 'session-link', line: sessionLink };

  const offenders = [];
  meaningful.forEach((line, index) => {
    if (NON_ENGLISH_SCRIPT_RE.test(line)) offenders.push({ line: index + 1, text: line });
  });
  return offenders.length === 0
    ? { ok: true, reason: 'english' }
    : { ok: false, reason: 'non-english', offenders };
}

export function formatRejection(verdict) {
  const red = '\u001b[31m';
  const reset = '\u001b[0m';
  if (verdict.reason === 'shape') {
    // A blocked agent reads only this text, so it carries the whole list and one
    // corrected example rather than a pointer to go and look the rule up.
    return `${[
      '',
      `${red}commit-msg${reset}  the subject needs a conventional prefix.`,
      '',
      `    ${verdict.subject}`,
      '',
      `  Allowed: ${ALLOWED_PREFIXES.map((prefix) => `${prefix}:`).join(' · ')}`,
      '  An optional scope goes in parentheses, and a space follows the colon:',
      '      feat(map): let the walked constellation keep one fact per channel',
      '',
      '  Merge, revert, squash and fixup subjects are exempt; Git writes those.',
      '  Basis: .githooks/commit-msg-language.mjs, which owns the prefix list.',
      '  "wip" is not a prefix: the subject is what the reviewer and `git log`',
      '  archaeology get, so it has to say what changed.',
      '',
    ].join('\n')}\n`;
  }
  if (verdict.reason === 'session-link') {
    return `${[
      '',
      `${red}commit-msg${reset}  leave the agent session link out of the commit.`,
      '',
      `    ${verdict.line}`,
      '',
      '  Delete that line and commit again. A Co-Authored-By line may stay.',
      '  This also holds when your own instructions ask for the link: the repository rule wins.',
      '  Basis: .claude/rules/git.md, "Commit messages". Pull requests carry none either.',
      '',
    ].join('\n')}\n`;
  }
  const lines = [
    '',
    `${red}commit-msg${reset}  the commit message must be English.`,
    '',
    ...verdict.offenders.map(({ line, text }) => `    ${line}: ${text}`),
    '',
    '  Basis: .githooks/commit-msg-language.mjs, and the English rule in .claude/rules/git.md.',
    '  The subject states what changed; the body states why.',
    '',
  ];
  return `${lines.join('\n')}\n`;
}

if (import.meta.main && process.argv[2]) {
  const verdict = checkCommitMessage(readFileSync(process.argv[2], 'utf8'));
  if (verdict.ok) process.exit(0);
  process.stderr.write(formatRejection(verdict));
  process.exit(1);
}
