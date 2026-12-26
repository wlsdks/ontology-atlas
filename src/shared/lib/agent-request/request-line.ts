import { oneLine, quotedLine } from '@/shared/lib/agent-request/data-block';

/**
 * A request Atlas wrote is one short line on screen. The line opens what is sent too, because the
 * agent keeps the only copy of the conversation: told again, it brings the line back. The line may
 * name a file of the folder, so it is quoted, and a file named like an instruction stays a name.
 */
const NAME = 'Ontology Atlas: ';
const LINE = /^Ontology Atlas: (`+)(?!`)(.+)\1\n\n([\s\S]+)$/;
/** An agent names a conversation by its first words, on one line and often cut short. */
const LINE_IN_TITLE = /^Ontology Atlas: (`+)(?!`)(.+)/;

export function withRequestLine(text: string, shown: string | undefined): string {
  return shown && oneLine(shown) ? `${NAME}${quotedLine(shown)}\n\n${text}` : text;
}

export function readRequestLine(sent: string): { text: string; shown?: string } {
  const [, , line, text] = LINE.exec(sent) ?? [];
  const shown = line && oneLine(line);
  return shown && text ? { text, shown } : { text: sent };
}

export function titleWithoutRequest(title: string): string {
  const [, tick, rest] = LINE_IN_TITLE.exec(title.trim()) ?? [];
  return (tick && rest && oneLine(rest.split(tick)[0]!)) || title;
}
