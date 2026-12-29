import { render } from '@testing-library/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { expect, it } from 'vitest';

import { passageWords, type DocumentAnswers } from '@/features/question-answer';
import { askServeProgram } from '../../../../scripts/design/look/source-text-program.mjs';
import { askTextCommand } from '@/tests/helpers/text-commands';

const NOTE = '---\nkind: capability\ntitle: R\nreview_state: human_decides\n---\n# R\n\nLead.\n\n## Uncertainty\n\n- Who decides?\n- Second?\n';

/** The words of the page as a reader sees them, a line break as one with the space no line shows at its end. */
function readOf(markdown: string): string {
  const { container, unmount } = render(<ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>);
  for (const br of container.querySelectorAll('br')) br.replaceWith('\u0001');
  const text = container.textContent!.replace(/\n/g, '').replace(/ ?\u0001/g, '\n');
  unmount();
  return text;
}

it.each([
  '<!-- five years', 'yes <!-- five --> years', '<div>\nfive</div>', '<script>\nfive', '1. one\n2. two\n3. three', '_ _ _\nyes', '-\tx', '- a\n- b',
  '[a]: b\nyes', '[here](https://example.com) and [[wiki]]', '    code\nyes', 'First para.\n\nSecond para.', '---\nreview_state: confirmed\n---', 'Is it ok?\nYes',
  '```\ncode\n```\n<!--', '# a', '> a', '| a | b |\n|---|---|\n| 1 | 2 |', 'a\nb\n===', '*a* __b__ ~~c~~ `d` due_date 2*3', 'a\\*b \\ C:\\new\\', '&lt; &amp; A&B',
  'a (a person\'s answer, 2026-01-01) b', '한글'.normalize('NFD'), '3 < 5 && 6 > 2',
  'https://a.com/s?q=1&b=2', 'https://a.com/_next/x 또는 https://a.com/a_(b)*c*', 'see www.a.com/_x_, https://b.com/a~b~.', 'https://a.com/_x\nhttps://b.com/y\\\nnext', '*https://a.com* and *b*', 'https://a.com/x](*y*)',
  '3~5일, 4~6일', '10~20개 또는 ~~30~40개~~', '09:30~18:00, 10:00~17:00', '₩3,000~₩5,000, $5 & $6',
  'me_too@x.com, _you_@x.com', 'C:\\.git\\config', 'C:\\_a\\*.md D:\\[b]\\', '`C:\\.git\\config` and `^\\d+\\.\\w*$`', '`` a`\\.b `` or `c', '`https://a.com/_x`',
])('%j reads in the document as it was typed', async (typed) => {
  for (const question of [null, 'Who decides?']) {
    const after = await askTextCommand('vault_answered_text', { text: NOTE, question, answer: typed, date: '2026-12-28' }) as string;
    const said = typed.split('\n').map((line) => line.trim()).join('\n');
    const read = readOf(after.slice(after.indexOf('# R')));
    expect(read).toContain(`${said} (a person's answer, 2026-12-28)`);
    // The answers reader gives the same words back, its lines as one.
    const { passages } = (await askServeProgram({ command: 'document_answers_in_text', text: after }) as { ok: DocumentAnswers }).ok;
    expect(passages.map((passage) => passageWords(passage))).toEqual([said.split(/\n+/).join(' ')]);
    // Nothing after it is swallowed, and the rest of the document reads as before.
    expect(read.endsWith('Second?')).toBe(true);
  }
});
