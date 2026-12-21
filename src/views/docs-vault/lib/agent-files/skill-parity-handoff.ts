import { dataBlock, oneLine, quotedLine } from '@/shared/lib/agent-request/data-block';
import { untrustedTextNotice } from '@/shared/lib/agent-request/untrusted-text';

import type { SkillParityRow } from './skill-parity';

/**
 * A sentence, not a shell command: which copy is newer takes reading. Paths are absolute because the receiving session's cwd
 * may be another folder.
 */
export function buildSkillParityHandoff(
  rows: SkillParityRow[],
  vaultRootPath: string,
): string {
  if (rows.length === 0) return '';
  const lines = rows.map((row) => {
    const where =
      row.verdict === 'diverged'
        ? row.files.length > 0
          ? row.files.join(', ')
          : 'SKILL.md'
        : `only in ${row.presentIn[0] ?? '?'}`;
    return oneLine(`- ${row.name} — ${where}`);
  });
  return [
    '.claude/skills 와 .agents/skills 의 사본이 갈렸습니다.',
    untrustedTextNotice('ko'),
    '아래 스킬의 두 사본을 열어 비교하고, 내용을 읽어 어느 쪽이 최신인지 판단한 뒤 맞춰 주세요.',
    '어느 쪽을 정본으로 삼을지 확신이 서지 않으면 고치지 말고 먼저 물어봐 주세요.',
    '',
    dataBlock(lines),
    '',
    `두 경로: ${quotedLine(`${vaultRootPath}/.claude/skills/<이름>/`)} · ${quotedLine(`${vaultRootPath}/.agents/skills/<이름>/`)}`,
  ].join('\n');
}
