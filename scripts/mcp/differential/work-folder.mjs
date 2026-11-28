// The folder a run works in, and how a path into it is written in a golden: `$WORK`, whatever the
// system and however the server spelled it.
//
// The goldens were recorded on macOS, where the temporary folder `/var/folders/...` is a link to
// `/private/var/folders/...`. A server that resolves links (the vault is compared as a real path)
// answered with the `/private` spelling, and one that echoes what it was sent answered without
// it; a missing path the harness named through the link was compared as written, outside the
// real vault, and refused. So every run reaches its folder through a link the harness makes
// (`reachThroughLink`), on every system: the server meets the same two spellings everywhere, and
// a refusal the goldens hold comes from the same real-path comparison on Linux and Windows too.
//
// A golden keeps `/private$WORK` where the recording named the real path; that is the same folder
// as `$WORK` and is read as `$WORK` (`withoutRecordingLink`).
//
// On Windows one folder has more spellings: `C:\` or `c:\`, `\` or `/`, a `\\?\` prefix from a
// resolver that does not strip it, the 8.3 short name the runner's temporary folder has
// (`RUNNER~1`) beside the long one a resolver returns, and inside an answer the same text escaped
// once (a JSON string) or twice (JSON inside a JSON string). Each is written `$WORK`, and the
// separators of the path that follows are written `/`, as in the goldens.
import { existsSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const WORK_TOKEN = '$WORK';
const RECORDING_LINK = `/private${WORK_TOKEN}`;
const LINK_NAME = 'through-a-link';
const FOLDER_NAME = 'folders';
const VERBATIM = '\\\\?\\';

/**
 * `<root>/through-a-link`, a link to `<root>/folders`: the folder every worker, template and
 * snapshot of a run lives under. A directory junction on Windows, which needs no privilege.
 */
export function reachThroughLink(root, { platform = process.platform } = {}) {
  const real = path.join(root, FOLDER_NAME);
  const link = path.join(root, LINK_NAME);
  mkdirSync(real, { recursive: true });
  if (!existsSync(link)) symlinkSync(real, link, platform === 'win32' ? 'junction' : 'dir');
  return link;
}

/** Whether `directory`'s file system tells `a` from `A`: a probe file is looked up in the other case. */
export function isCaseSensitive(directory) {
  mkdirSync(directory, { recursive: true });
  const probe = path.join(directory, `case-probe-${process.pid}`);
  writeFileSync(probe, '');
  try {
    return !existsSync(path.join(directory, `CASE-PROBE-${process.pid}`));
  } finally {
    rmSync(probe, { force: true });
  }
}

function resolvedSpellings(directory) {
  const found = [directory];
  if (existsSync(directory)) {
    found.push(realpathSync(directory));
    try {
      found.push(realpathSync.native(directory));
    } catch {
      // A resolver that fails leaves the spellings already found.
    }
  }
  return found;
}

/** One escape level deeper: the text as it reads inside a JSON string. */
const escapedOnce = (text) => JSON.stringify(text).slice(1, -1);

/**
 * Every spelling of `workDir` in text the harness reads, each with the separator it uses, at
 * escape level 0 (as on disk). `resolve` gives the spellings of the folder itself.
 * @returns {{ text: string, separator: string }[]}
 */
export function plainSpellings(workDir, { platform = process.platform, resolve = resolvedSpellings } = {}) {
  const spellings = new Map();
  for (const found of resolve(workDir)) {
    if (platform !== 'win32') {
      spellings.set(found, '/');
      continue;
    }
    const bare = found.startsWith(VERBATIM) ? found.slice(VERBATIM.length) : found;
    const drive = /^[A-Za-z]:/.test(bare) ? bare[0] : null;
    const letters = drive ? [drive.toUpperCase(), drive.toLowerCase()] : [null];
    for (const letter of letters) {
      const lettered = letter ? `${letter}${bare.slice(1)}` : bare;
      for (const separator of ['\\', '/']) {
        const written = lettered.replaceAll(/[\\/]/g, separator);
        spellings.set(written, separator);
        if (separator === '\\' && letter) spellings.set(`${VERBATIM}${written}`, separator);
      }
    }
  }
  return [...spellings].map(([text, separator]) => ({ text, separator }));
}

/** Every literal that names the work folder in an answer, longest first so none is cut by a shorter one. */
export function workFolderLiterals(workDir, options) {
  const literals = new Set();
  for (const { text } of plainSpellings(workDir, options)) {
    const once = escapedOnce(text);
    literals.add(text);
    literals.add(once);
    literals.add(escapedOnce(once));
  }
  return [...literals].sort((a, b) => b.length - a.length);
}

// A segment of a path: anything but a separator and the characters that end a path in prose or JSON.
const SEGMENT = /^[^\\/"'`<>|*?\r\n\t\u0000-\u001f)\]},;]+/;
// What follows a backslash that is a JSON escape (`\n`, `\"`), not a separator.
const JSON_ESCAPE = /^["\\/bfnrtu]/;

/**
 * `$WORK` followed by Windows separators, with those separators written `/`. The width of the first
 * separator (`\`, `\\` escaped once, `\\\\` escaped twice) is the text's escape level, and only
 * separators of that width continue the path, so `\n` after a path in a JSON string stays an escape.
 */
export function slashesAfterWork(text) {
  let result = '';
  let from = 0;
  for (let at = text.indexOf(WORK_TOKEN); at !== -1; at = text.indexOf(WORK_TOKEN, from)) {
    let cursor = at + WORK_TOKEN.length;
    result += text.slice(from, cursor);
    let width = null;
    for (;;) {
      const rest = text.slice(cursor);
      let separator = 0;
      while (rest[separator] === '\\') separator += 1;
      if (separator === 0 && rest[0] === '/') separator = -1;
      if (separator === 0) break;
      if (separator > 0) {
        if (width === null) {
          if (![1, 2, 4].includes(separator)) break;
          // The first segment is `case` or `home`; an escape letter there is `\n` after the folder itself.
          if (separator < 4 && JSON_ESCAPE.test(rest.slice(separator))) break;
          width = separator;
        } else if (separator !== width) {
          break;
        }
      }
      const segment = SEGMENT.exec(rest.slice(Math.abs(separator)));
      if (!segment) break;
      result += `/${segment[0]}`;
      cursor += Math.abs(separator) + segment[0].length;
    }
    from = cursor;
  }
  return result + text.slice(from);
}

/** `text` with every spelling of the work folder (`literals`) as `$WORK`. */
export function replaceWorkFolder(text, literals, { platform = process.platform } = {}) {
  let result = text;
  for (const literal of literals) result = result.replaceAll(literal, WORK_TOKEN);
  if (platform === 'win32') result = slashesAfterWork(result);
  return withoutRecordingLink(result);
}

/** A golden's `/private$WORK`, the recording's real path, as the `$WORK` it is. */
export function withoutRecordingLink(text) {
  return typeof text === 'string' ? text.replaceAll(RECORDING_LINK, WORK_TOKEN) : text;
}

/**
 * Every absolute spelling of `relative` (`case/repo`) below the work folder, as a server would hash
 * it: each plain spelling of the folder joined with its own separator.
 */
export function absoluteSpellings(workDir, relative, options) {
  const parts = relative.split('/');
  return plainSpellings(workDir, options).map(({ text, separator }) => [text, ...parts].join(separator));
}
