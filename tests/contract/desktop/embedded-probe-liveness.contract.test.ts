import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Linter } from 'eslint';
import globals from 'globals';
import { describe, expect, it } from 'vitest';

/**
 * Bans a parenthesised `null`/`undefined` literal where its value is used in the verifier
 * JavaScript: each `webview_verify/*.js` file and each `r#"…"#` script in `app_shell/webview_verify.rs`.
 * `x ?? null`, `=== undefined` and `return null` stay legal; the parentheses mark substitution residue.
 */

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const libSource = readFileSync(join(repoRoot, 'src-tauri/src/app_shell/webview_verify.rs'), 'utf8');
const verifyDir = join(repoRoot, 'src-tauri/src/app_shell/webview_verify');

/** One scanned script: where it lives, the line its body starts on, and the body itself. */
interface Script {
  origin: string;
  /** 1-based line of the body's first character inside `origin`. */
  line: number;
  body: string;
}

/** Every `r#"…"#` block in `app_shell/webview_verify.rs` — the still-embedded scripts, and nothing else uses them. */
function embeddedScripts(source: string): Script[] {
  const blocks: Script[] = [];
  const opener = /r#"/g;
  let match: RegExpExecArray | null;
  while ((match = opener.exec(source)) !== null) {
    const from = match.index + match[0].length;
    const to = source.indexOf('"#', from);
    if (to < 0) break;
    blocks.push({
      origin: 'src-tauri/src/app_shell/webview_verify.rs',
      line: source.slice(0, from).split('\n').length,
      body: source.slice(from, to),
    });
    opener.lastIndex = to + 2;
  }
  return blocks;
}

/** Every extracted probe file under `src-tauri/src/app_shell/webview_verify/`. */
function extractedScripts(): Script[] {
  return readdirSync(verifyDir)
    .filter((name) => name.endsWith('.js'))
    .sort()
    .map((name) => ({
      origin: `src-tauri/src/app_shell/webview_verify/${name}`,
      line: 1,
      body: readFileSync(join(verifyDir, name), 'utf8'),
    }));
}

/** The residue shapes, each meaning "this expression can never do anything". */
const DEAD_LITERAL_USES: { label: string; pattern: RegExp }[] = [
  { label: 'used as a ternary condition', pattern: /\((?:null|undefined)\)\s*\n?\s*\?/g },
  { label: 'used as a call or property receiver', pattern: /\((?:null|undefined)\)\s*\./g },
  { label: 'used as an operand of && or ||', pattern: /\((?:null|undefined)\)\s*(?:&&|\|\|)/g },
  { label: 'passed as an argument', pattern: /\(\s*\((?:null|undefined)\)\s*[,)]/g },
];

const fileScripts = extractedScripts();
const libScripts = embeddedScripts(libSource);
const scripts = [...fileScripts, ...libScripts];

/** Names Rust writes a value over before the script runs. */
const FILLED_BY_RUST = Object.fromEntries(
  [libSource, ...readdirSync(verifyDir).filter((name) => name.endsWith('.rs')).map((name) => readFileSync(join(verifyDir, name), 'utf8'))]
    .flatMap((source) => [...source.matchAll(/"(__[A-Z_]+__)"/g)])
    .map((match) => [match[1], 'readonly'] as const),
);

/** A `format!` template as the page gets it: doubled braces are one brace, and `{name}` is a value. */
function asWritten(body: string): string {
  if (!body.includes('{{')) return body;
  return body.replace(/\{\{|\}\}|\{\w+\}/g, (part) => (part === '{{' ? '{' : part === '}}' ? '}' : 'null'));
}

function locate(script: Script, offsetInBody: number): string {
  const line = script.line + script.body.slice(0, offsetInBody).split('\n').length - 1;
  return `${script.origin}:${line}`;
}

describe('the verifier JavaScript contains no dead literals', () => {
  it('finds the probe scripts at all', () => {
    // A gate that scans nothing reports a clean sweep: the DOM marker probe's size proves the
    // files were read, and the `format!`-templated scripts keep `app_shell/webview_verify.rs` in scope.
    expect(fileScripts.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...fileScripts.map((script) => script.body.length))).toBeGreaterThan(10_000);
    expect(libScripts.length).toBeGreaterThan(0);
  });

  it('leaves no parenthesised null or undefined in a position that uses the value', () => {
    const offenders: string[] = [];

    for (const script of scripts) {
      for (const { label, pattern } of DEAD_LITERAL_USES) {
        for (const hit of script.body.matchAll(pattern)) {
          offenders.push(
            `${locate(script, hit.index ?? 0)} — ${label}: ${hit[0].replace(/\s+/g, ' ')}`,
          );
        }
      }
    }

    expect(
      offenders,
      'dead literals left in the embedded JavaScript compute nothing, yet the fields built from ' +
        'them are still emitted as evidence and still read by the verifiers:\n' +
        offenders.slice(0, 30).join('\n'),
    ).toEqual([]);
  });

  it('references no identifier the script never declares', () => {
    // No other lane runs the scripts, and one missing name makes the probe throw before its first marker.
    const linter = new Linter();
    const undeclared = scripts.filter(({ body }) => body.includes('=>')).flatMap((script) =>
      linter
        .verify(asWritten(script.body), {
          languageOptions: { sourceType: 'script', globals: { ...globals.browser, ...FILLED_BY_RUST } },
          linterOptions: { reportUnusedDisableDirectives: 'off' },
          rules: { 'no-undef': 'error' },
        })
        .map(({ line, message }) => `${script.origin}:${script.line + line - 1} ${message}`),
    );
    expect(undeclared, 'the script throws on its first use of a missing name and emits no marker').toEqual([]);
  });

  it('still allows the ordinary uses of null and undefined', () => {
    // A gate that fires on legitimate JavaScript gets deleted rather than obeyed, so the boundary
    // is asserted rather than assumed.
    for (const legal of ['const a = x ?? null;', 'if (y === undefined) {}', 'return null;']) {
      for (const { pattern } of DEAD_LITERAL_USES) {
        expect([...legal.matchAll(pattern)], `${legal} must stay legal`).toEqual([]);
      }
    }
    // And the residue itself is asserted to match, so a broken pattern cannot pass by finding nothing.
    const residue = 'const s = (null) ? Array.from((null).querySelectorAll("x")) : [];';
    expect(DEAD_LITERAL_USES.some(({ pattern }) => pattern.test(residue))).toBe(true);
  });
});
