import type { ReactNode } from 'react';

/**
 * Whether a `code` element is a block of its own. `react-markdown` names only the language, which a
 * fence or an indented block may leave out; a block's text always ends its last line, while code
 * inside a sentence holds no line break.
 */
export function isCodeBlock(className: string | undefined, children: ReactNode): boolean {
  return /language-/.test(className ?? '') || (typeof children === 'string' && children.endsWith('\n'));
}
