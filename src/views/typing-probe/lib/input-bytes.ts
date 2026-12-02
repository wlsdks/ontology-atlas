/** What one `onData` or `onBinary` payload holds, as bytes and as a reading of what sent it. */

const encoder = new TextEncoder();

export const BRACKETED_PASTE_START = '\x1b[200~';
export const BRACKETED_PASTE_END = '\x1b[201~';
/** Shift+Enter's two forms: the kitty keyboard protocol's, and Meta+Enter for a program without it. */
const NEWLINE_KEYS = new Set(['\x1b[13;2u', '\x1b\r']);

/** UTF-8 bytes as two-digit hex, space-separated. A binary payload is already one byte per char. */
export function hexOf(data: string, binary = false): string {
  const bytes = binary ? Array.from(data, (char) => char.charCodeAt(0) & 0xff) : Array.from(encoder.encode(data));
  return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(' ');
}

export function byteLength(data: string, binary = false): number {
  return binary ? data.length : encoder.encode(data).length;
}

/** The payload with control characters spelled out, so an escape or a carriage return is visible. */
export function visibleText(data: string): string {
  let out = '';
  for (const char of data) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '\x1b') out += '\\e';
    else if (char === '\r') out += '\\r';
    else if (char === '\n') out += '\\n';
    else if (char === '\t') out += '\\t';
    else if (code === 0x7f) out += '\\x7f';
    else if (code < 0x20) out += `\\x${code.toString(16).padStart(2, '0')}`;
    else out += char;
  }
  return out;
}

const SGR_MOUSE = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;

function describeSgrMouse(data: string): string | null {
  const reports = [...data.matchAll(SGR_MOUSE)];
  if (reports.length === 0) return null;
  return reports
    .map(([, buttonText, column, row, final]) => {
      const button = Number(buttonText);
      const where = `col ${column}, row ${row}`;
      if (button & 64) return `mouse report: wheel ${button & 1 ? 'down' : 'up'} at ${where}`;
      if (button & 32) return `mouse report: drag at ${where}`;
      return `mouse report: button ${button & 3} ${final === 'M' ? 'press' : 'release'} at ${where}`;
    })
    .join('; ');
}

/** A short reading of the payload: which key or event most likely produced it. */
export function describePayload(data: string): string {
  if (data.startsWith(BRACKETED_PASTE_START)) {
    const closed = data.endsWith(BRACKETED_PASTE_END);
    const inner = pasteContent(data);
    const lines = inner.split(/\r\n|\r|\n/).length;
    return `bracketed paste, ${lines} line${lines === 1 ? '' : 's'}${closed ? '' : ' (no closing marker in this payload)'}`;
  }
  const sgr = describeSgrMouse(data);
  if (sgr) return sgr;
  if (data.startsWith('\x1b[M') && data.length >= 6) {
    const button = data.charCodeAt(3) - 32;
    const kind = button & 64 ? `wheel ${button & 1 ? 'down' : 'up'}` : `button ${button & 3}`;
    return `mouse report (X10 encoding): ${kind} at col ${data.charCodeAt(4) - 32}, row ${data.charCodeAt(5) - 32}`;
  }
  if (data === '\r') return 'carriage return (Enter)';
  if (data === '\n') return 'line feed';
  if (data === '\x1b\r') return 'escape + carriage return (Meta+Enter: newline without the kitty protocol)';
  if (data === '\x1b[13;2u') return 'CSI 13;2u (Shift+Enter in the kitty keyboard protocol)';
  if (data === '\x7f') return 'delete (Backspace)';
  if (data.startsWith('\x1b')) return 'escape sequence';
  const chars = [...data].length;
  return `text, ${chars} character${chars === 1 ? '' : 's'}`;
}

/** The text between the bracketed-paste markers. */
export function pasteContent(data: string): string {
  let inner = data.slice(BRACKETED_PASTE_START.length);
  if (inner.endsWith(BRACKETED_PASTE_END)) inner = inner.slice(0, -BRACKETED_PASTE_END.length);
  return inner;
}

/**
 * What the stand-in program writes back for a typed payload: printable text as is, Enter as a new
 * line, either Shift+Enter form as a new line (as an agent's prompt would), Backspace as an erase, other
 * control characters in caret notation. Any other escape sequence is logged only; echoing it would make the
 * terminal act on it.
 */
export function echoFor(data: string): string {
  if (data.startsWith(BRACKETED_PASTE_START)) return pasteContent(data).replace(/\r\n|\r|\n/g, '\r\n');
  if (NEWLINE_KEYS.has(data)) return '\r\n';
  if (data.startsWith('\x1b')) return '';
  let out = '';
  for (const char of data) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '\r') out += '\r\n';
    else if (code === 0x7f) out += '\b \b';
    else if (code < 0x20 && char !== '\t') out += `^${String.fromCharCode(code + 64)}`;
    else out += char;
  }
  return out;
}
