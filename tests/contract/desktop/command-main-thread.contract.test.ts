import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

import { repositoryFiles } from '../../helpers/repository-files';

/**
 * A `#[tauri::command]` without `(async)` runs on the main thread and stops the event loop, which
 * also delivers emitted progress events. Commands that wait on network, subprocess or filesystem
 * must be async; `pick_vault_directory` stays sync because `NSOpenPanel` needs the main thread.
 * Every command that stays sync is named below with its reason, so a new one is a decision.
 * A command that is `(async)` on a plain `fn` runs on a worker of the async runtime instead, and
 * hands that worker on before it waits.
 * An operation of the catalogue names no thread: a query is answered on the main thread and a fetch
 * on the blocking pool, so a read that waits must be declared a fetch.
 */

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const crateSource = join(repoRoot, 'src-tauri/src');

/** Commands that must stay on the main thread, with the reason they are exceptions. */
const MUST_STAY_ON_THE_MAIN_THREAD: { file: string; fn: string; because: string }[] = [
  {
    file: 'vault/location.rs',
    fn: 'pick_vault_directory',
    because: 'NSOpenPanel must open on the main thread and runs its own modal event loop',
  },
  {
    file: 'library/source_picker.rs',
    fn: 'pick_source_files',
    because: 'NSOpenPanel must open on the main thread and runs its own modal event loop',
  },
  {
    file: 'library/note_vault.rs',
    fn: 'pick_note_vault',
    because: 'NSOpenPanel must open on the main thread and runs its own modal event loop',
  },
  {
    file: 'app_shell/save_text_file.rs',
    fn: 'save_text_file',
    because: 'NSSavePanel must open on the main thread; the one text a screen holds is written when it closes',
  },
  {
    file: 'harness_scopes/mod.rs',
    fn: 'pick_harness_scope_file',
    because: 'NSOpenPanel must open on the main thread and runs its own modal event loop',
  },
];

/** Sync commands that only read memory or hand off a signal, so they never wait on the main thread. */
const NEVER_WAIT_ON_THE_MAIN_THREAD: { file: string; fn: string; because: string }[] = [
  { file: 'app_shell/deep_link.rs', fn: 'take_install_link', because: 'hands over an address held in memory' },
  { file: 'app_shell/quit.rs', fn: 'quit_words_held', because: 'keeps one flag in memory' },
  { file: 'app_shell/quit.rs', fn: 'quit_question_answered', because: 'keeps the answer in memory, or asks the event loop to end' },
  { file: 'acp/runtime.rs', fn: 'acp_install_progress', because: 'reads the last install event kept in memory' },
  { file: 'acp/session.rs', fn: 'acp_fix_agent_start', because: 'reads the fix start kept with the session in memory' },
  { file: 'acp/runtime.rs', fn: 'acp_node_plan', because: 'formats the pinned Node download address' },
  { file: 'acp/runtime.rs', fn: 'acp_install_plan', because: 'formats the pinned install command' },
  { file: 'agent_attention.rs', fn: 'attention_readiness', because: 'asks whether the notification plugin is loaded' },
  { file: 'agent_attention.rs', fn: 'attention_notify', because: 'hands one notification to the system without waiting for it to show' },
  { file: 'agent_attention.rs', fn: 'attention_request', because: 'asks the window for attention, which the main thread serves' },
  { file: 'agent_attention.rs', fn: 'attention_window_focused', because: 'reads the window focus, which the main thread serves' },
  { file: 'vault/map_analysis_record.rs', fn: 'widest_mapped_share', because: 'divides the few counts it is given' },
  { file: 'automations/map_check.rs', fn: 'stop_map_check', because: 'sets the stop flag of a map check' },
  { file: 'open_vault/session.rs', fn: 'open_vault_resync', because: 'hands a resync to the open folder\'s own worker without waiting for it' },
  { file: 'open_vault/parts_in_flight.rs', fn: 'open_vault_part_taken', because: 'counts down the open\'s parts in flight under one lock' },
  { file: 'library/dropped.rs', fn: 'arm_source_drop', because: 'sets one flag' },
  { file: 'library/note_vault.rs', fn: 'stop_note_vault_scan', because: 'sets one flag' },
  { file: 'library/running_imports.rs', fn: 'stop_source_import', because: 'sets the stop flag of a running import' },
  { file: 'llm/agent_turn/command.rs', fn: 'agent_turn_gate', because: 'stores the answer of the tool call a turn waits on and wakes it' },
  { file: 'llm/requests.rs', fn: 'llm_chat_prepare', because: 'registers a request id in memory' },
  { file: 'llm/requests.rs', fn: 'llm_chat_cancel', because: 'signals a request in memory to stop' },
  { file: 'organization/hand.rs', fn: 'organization_relation_choices', because: 'reads a fixed table' },
  { file: 'organization/map.rs', fn: 'organization_map_find', because: 'matches titles the page sent and reads no file' },
  { file: 'update_install.rs', fn: 'update_install_target', because: 'reads the bundle kind the build and its environment name' },
  { file: 'update_offer.rs', fn: 'update_required_system_version', because: 'compares the feed the page sent with the running macOS version' },
  { file: 'vault_agent_tools.rs', fn: 'vault_agent_tools_close', because: 'sends a kill signal without waiting for the call in flight' },
];

/**
 * Sync commands doing brief local work the main thread should not do. Known debt: each should
 * become async, and the list may only shrink (`MAIN_THREAD_DEBT_BASELINE`).
 */
const MAIN_THREAD_DEBT: { file: string; fn: string; because: string }[] = [
  { file: 'acp/session.rs', fn: 'acp_command_verdict', because: 'resolves paths and reads the project binding file' },
  { file: 'app_shell/mod.rs', fn: 'open_external_url', because: 'starts the system opener, without waiting for it' },
  { file: 'meaning_transition_archive.rs', fn: 'observe_meaning_transition_root', because: 'resolves the vault folder and reads its metadata' },
  { file: 'vault/location.rs', fn: 'ensure_default_vault_parent_dir', because: 'creates and resolves a folder' },
];
const MAIN_THREAD_DEBT_BASELINE = 5;

/** Both hand the worker on; the second also makes a quit wait for the body. */
const HANDS_ON = /\bin_place(?:_to_the_end)?\(/;

/**
 * `(async)` commands whose every call stays in the app's memory, so they run on the runtime's
 * worker as they are. Any other hands the worker on with `crate::blocking::in_place`, or with
 * `in_place_to_the_end` where a quit has to wait for it, before it waits: once as many commands wait as the runtime has workers, nothing else on it moves.
 * This file sees a wait only in the command's own file, one call deep. A wait in another file, or
 * a lock another thread keeps while it waits, is for whoever adds a name here to rule out.
 */
const NEVER_WAIT_ON_A_WORKER: { file: string; fn: string; because: string }[] = [
  { file: 'audit_read.rs', fn: 'audit_read_cancel', because: 'drops one reader from the registry, behind a lock no holder keeps across a wait' },
  { file: 'library/round_texts.rs', fn: 'read_round_texts', because: 'reads the round out of texts the page sent' },
  { file: 'meaning_transition_archive/record.rs', fn: 'meaning_transition_prepare', because: 'checks and prints one record from its input' },
  { file: 'meaning_transition_archive/record.rs', fn: 'meaning_transition_verify', because: 'checks one record text' },
  { file: 'meaning_transition_archive/record.rs', fn: 'meaning_transition_parse', because: 'parses one record text' },
  { file: 'vault/edit.rs', fn: 'vault_edit_text', because: 'edits the frontmatter of a text the page sent' },
  { file: 'vault/edit.rs', fn: 'vault_edit_moved_text', because: 'rewrites a text the page sent for its new name' },
  { file: 'vault/edit.rs', fn: 'vault_edit_description', because: 'edits the description of a text the page sent' },
  { file: 'vault/edit.rs', fn: 'vault_edit_evidence_mark', because: 'marks the evidence of a text the page sent' },
  { file: 'vault/edit.rs', fn: 'vault_edit_patch_preview', because: 'previews a patch over a text the page sent' },
  { file: 'vault/edit.rs', fn: 'vault_edit_slug', because: 'derives a slug from a title' },
  { file: 'vault/note_texts.rs', fn: 'read_note_texts', because: 'parses texts the page sent' },
  { file: 'vault/recorded_unknowns.rs', fn: 'recorded_unknowns_in_texts', because: 'reads the unknowns out of texts the page sent' },
  { file: 'work_status/cleanup.rs', fn: 'work_status_cleanup_close', because: 'forgets the offered plan, behind a lock no holder keeps across a wait' },
];

/** Operations answered on the main thread, each with why it never waits. Any other read is a `Fetch`. */
const QUERIES: { operation: string; because: string }[] = [];

/** Steps of `setup` in `lib.rs`, which runs on the main thread before the window shows, so a wait there delays every launch. */
const LAUNCH_STEPS: { file: string; fn: string }[] = [{ file: 'app_shell/tray.rs', fn: 'install_native_tray' }];

function source(file: string): string {
  return readFileSync(join(crateSource, file), 'utf8').replace(/\r\n/g, '\n');
}

function rustFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return rustFiles(path);
    return entry.name.endsWith('.rs') ? [path] : [];
  });
}

/** The operations `body` declares, by kind; its tests declare their own. */
function readsOf(body: string): { queries: string[]; fetches: string[] } {
  const declared = (kind: string) => [...codeOnly(body).matchAll(new RegExp(`^[ \\t]*impl(?:<[^\\n]*>)? (?:\\w+::)*${kind} for (\\w+)`, 'gm'))].map((match) => match[1]!);
  return { queries: declared('Query'), fetches: declared('Fetch') };
}

const COMMAND_ATTRIBUTE = /^[ \t]*#\[tauri::command\b/gm;
/** The attribute, any attributes or comments rustfmt keeps between it and the `fn`, then the `fn`. */
const COMMAND_DEFINITION =
  /^[ \t]*#\[tauri::command(\([^)]*\))?\][ \t]*\n(?:[ \t]*(?:#\[[^\n]*\]|\/\/[^\n]*)[ \t]*\n)*[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?(async[ \t]+)?fn[ \t]+(\w+)/gm;

interface CommandDefinition {
  file: string;
  fn: string;
  sync: boolean;
  /** `(async)` on a plain `fn`: Tauri runs the body on a worker of the async runtime. */
  onWorker: boolean;
}

/** Every command in `body`, and how many command attributes it holds, so none escapes the parse. */
function commandsOf(file: string, body: string): { commands: CommandDefinition[]; attributes: number } {
  const commands = [...body.matchAll(COMMAND_DEFINITION)].map((match) => ({
    file,
    fn: match[3],
    sync: !match[1]?.includes('async') && !match[2],
    onWorker: Boolean(match[1]?.includes('async')) && !match[2],
  }));
  return { commands, attributes: body.match(COMMAND_ATTRIBUTE)?.length ?? 0 };
}

function everyCommand(): { commands: CommandDefinition[]; attributes: number } {
  const found = rustFiles(crateSource).map((path) => commandsOf(relative(crateSource, path), source(relative(crateSource, path))));
  return {
    commands: found.flatMap(({ commands }) => commands),
    attributes: found.reduce((sum, { attributes }) => sum + attributes, 0),
  };
}

/** Comments and string or char literals, so a word inside one is never read as a call. */
const NOT_CODE =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^\\"])*"|'(?:\\u\{[0-9a-fA-F]+\}|\\.|[^\\'\n])'/g;

function codeOnly(text: string): string {
  return text.replace(NOT_CODE, '""');
}

/** Each body of a `fn name` in `body`: rustfmt closes it on the first `}` line at the `fn`'s indent. */
function functionBodies(body: string, name: string): string[] {
  const lines = body.split('\n');
  const opening = new RegExp(`^(\\s*)(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?fn\\s+${name}\\b`);
  return lines.flatMap((line, index) => {
    const match = opening.exec(line);
    if (!match) return [];
    const end = lines.findIndex((closing, at) => at > index && closing === `${match[1]}}`);
    return end === -1 ? [] : [lines.slice(index, end + 1).join('\n')];
  });
}

/** Calls that wait on something outside the app's memory. */
const BLOCKING_CALLS: { pattern: RegExp; waitsOn: string }[] = [
  { pattern: /\.(?:write_all|read_to_end|read_to_string|read_line)\(|\.flush\(\)/, waitsOn: 'a stream' },
  { pattern: /\bCommand::new\(|\.(?:wait|wait_with_output|output)\(\)/, waitsOn: 'a program' },
  { pattern: /\bfs::|\bFile::(?:open|create)\(|\bcanonicalize\(/, waitsOn: 'the disk' },
  { pattern: /\.(?:recv|join|blocking_recv)\(\)|\.recv_timeout\(|\bthread::sleep\(|\bblock_on\(/, waitsOn: 'another thread' },
  { pattern: /\.(?:get_password|set_password|delete_credential)\(/, waitsOn: 'the Keychain' },
];

/**
 * What a command's own body, or the body of a function of its own file that it calls, waits on.
 * One step deep: it refuses a "never waits" reason the code beside it contradicts.
 */
function blockingCallsOf(body: string, fn: string): string[] {
  const [own] = functionBodies(body, fn);
  if (!own) return [`no body found for ${fn}`];
  const ownCode = codeOnly(own);
  const called = new Set([...ownCode.matchAll(/\b([a-z_][a-z0-9_]*)\s*(?:::<[^>]*>)?\(/g)].map((match) => match[1]));
  called.delete(fn);
  const scanned = [
    { name: fn, code: ownCode },
    ...[...called].flatMap((name) => functionBodies(body, name).map((helper) => ({ name, code: codeOnly(helper) }))),
  ];
  return scanned.flatMap(({ name, code }) =>
    BLOCKING_CALLS.filter(({ pattern }) => pattern.test(code)).map(({ waitsOn }) => `${name} waits on ${waitsOn}`),
  );
}

const BUILDS_A_VALUE = new Set(['Err', 'Ok', 'Some', 'into', 'to_string']);

/** Whether a body calls nothing: the answer of a platform that lacks the command. */
function onlyAnswersAConstant(own: string, fn: string): boolean {
  const block = codeOnly(own).split(/\{\n/).slice(1).join('{\n');
  const calls = [...block.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*(?:::<[^>]*>)?\(/g)].map((match) => match[1]);
  return calls.every((name) => name !== fn && BUILDS_A_VALUE.has(name));
}

/**
 * Each body of command `fn` that neither hands its worker on nor only answers a constant, with
 * what it or a helper beside it waits on. A command built per platform has one body for each.
 */
function bodiesHoldingAWorker(body: string, fn: string): { waits: string[] }[] {
  const bodies = functionBodies(body, fn);
  return bodies
    .filter((own) => !HANDS_ON.test(codeOnly(own)) && !onlyAnswersAConstant(own, fn))
    .map((own) => {
      const withoutItsTwins = bodies.filter((twin) => twin !== own).reduce((text, twin) => text.replace(twin, ''), body);
      return { waits: blockingCallsOf(withoutItsTwins, fn) };
    });
}

/** The attribute immediately above the definition, or null when the function is not a command. */
function commandAttributeOf(body: string, fn: string): string | null {
  const match = new RegExp(`(#\\[tauri::command[^\\]]*\\])\\n(?:pub(?:\\(crate\\))? )?(async )?fn ${fn}\\b`).exec(body);
  return match ? (match[2] ? '#[tauri::command(async)]' : match[1]) : null;
}

describe('slow Tauri commands do not hold the macOS main thread', () => {
  it('answers no read on the main thread that is not named here with why it never waits', () => {
    const isTestFile = (path: string) => /(?:^|\/)(?:tests?|\w+_tests)(?:\.rs$|\/)/.test(path);
    const shipped = repositoryFiles('src-tauri')
      .filter((path) => /^src-tauri\/(?:crates\/[^/]+\/)?src\/.+\.rs$/.test(path) && !isTestFile(path))
      .map((path) => readsOf(readFileSync(join(repoRoot, path), 'utf8')));

    expect(shipped.flatMap(({ fetches }) => fetches).length, 'no fetch found').toBeGreaterThanOrEqual(12);
    expect(
      shipped.flatMap(({ queries }) => queries).sort(),
      'a query runs on the main thread, so one that waits on a disk, a program or a lock freezes the window: ' +
        'declare it a `Fetch`, or name it under QUERIES with why it never waits',
    ).toEqual(QUERIES.map(({ operation }) => operation).sort());
  });

  it('tells a query from a fetch by its declaration', () => {
    const declared = 'impl Query for OpenTabs {\n}\nimpl atlas_contract::Fetch for GitLog {\n}\n// impl Query for Commented {\n';
    expect(readsOf(declared)).toEqual({ queries: ['OpenTabs'], fetches: ['GitLog'] });
  });

  it('keeps the folder picker on the main thread', () => {
    for (const { file, fn, because } of MUST_STAY_ON_THE_MAIN_THREAD) {
      expect(commandAttributeOf(source(file), fn), `${file}::${fn} must stay sync — ${because}`).toBe(
        '#[tauri::command]',
      );
    }
  });

  it('names why each command left on the main thread is there', () => {
    const { commands, attributes } = everyCommand();
    expect(commands.length, 'every #[tauri::command] attribute must parse to its fn').toBe(attributes);
    const named = new Set(
      [...MUST_STAY_ON_THE_MAIN_THREAD, ...NEVER_WAIT_ON_THE_MAIN_THREAD, ...MAIN_THREAD_DEBT].map(
        ({ file, fn }) => `${file}::${fn}`,
      ),
    );
    const unnamed = commands.filter(({ sync }) => sync).map(({ file, fn }) => `${file}::${fn}`).filter((key) => !named.has(key));

    expect(
      unnamed,
      'these commands run on the main thread and no list here says why: make each async, or name it ' +
        'under NEVER_WAIT_ON_THE_MAIN_THREAD with what it does',
    ).toEqual([]);
  });

  it('lists only commands that still run on the main thread, and the debt never grows', () => {
    const sync = new Set(everyCommand().commands.filter((command) => command.sync).map(({ file, fn }) => `${file}::${fn}`));
    const moved = [...NEVER_WAIT_ON_THE_MAIN_THREAD, ...MAIN_THREAD_DEBT]
      .map(({ file, fn }) => `${file}::${fn}`)
      .filter((key) => !sync.has(key));

    expect(moved, 'these commands run off the main thread now; drop them from the list').toEqual([]);
    expect(MAIN_THREAD_DEBT.length).toBeLessThanOrEqual(MAIN_THREAD_DEBT_BASELINE);
  });

  it('refuses a "never waits" reason that the command or a helper beside it contradicts', () => {
    const contradicted = NEVER_WAIT_ON_THE_MAIN_THREAD.flatMap(({ file, fn }) =>
      blockingCallsOf(source(file), fn).map((call) => `${file}::${fn}: ${call}`),
    );

    expect(contradicted, 'a command that waits belongs off the main thread').toEqual([]);
  });

  it('waits on no program, file or other thread in a step the launch runs on the main thread', () => {
    const launch = source('lib.rs');
    for (const { fn } of LAUNCH_STEPS) expect(launch, `${fn} is no longer a launch step`).toContain(`${fn}(app)`);
    expect(
      LAUNCH_STEPS.flatMap(({ file, fn }) => blockingCallsOf(source(file), fn).map((call) => `${file}::${fn}: ${call}`)),
    ).toEqual([]);
  });
});

describe('a command that waits hands its async worker on', () => {
  const onWorker = everyCommand().commands.filter((command) => command.onWorker);
  const listed = new Set(NEVER_WAIT_ON_A_WORKER.map(({ file, fn }) => `${file}::${fn}`));

  it('reads the commands that run on a worker', () => {
    expect(onWorker.length, 'no `(async)` command on a plain fn was found').toBeGreaterThan(100);
  });

  it('hands the worker on in every command that is not listed as staying in memory', () => {
    const holding = onWorker
      .filter(({ file, fn }) => !listed.has(`${file}::${fn}`) && bodiesHoldingAWorker(source(file), fn).length > 0)
      .map(({ file, fn }) => `${file}::${fn}`);

    expect(
      [...new Set(holding)],
      'wrap the body in `crate::blocking::in_place(|| { … })`, or, when no call leaves memory, name the ' +
        'command under NEVER_WAIT_ON_A_WORKER with what it does',
    ).toEqual([]);
  });

  it('lists only commands that still run on a worker as they are, none of which waits', () => {
    const stale = NEVER_WAIT_ON_A_WORKER.filter(
      ({ file, fn }) =>
        !onWorker.some((command) => command.file === file && command.fn === fn) || bodiesHoldingAWorker(source(file), fn).length === 0,
    ).map(({ file, fn }) => `${file}::${fn}`);
    const contradicted = NEVER_WAIT_ON_A_WORKER.flatMap(({ file, fn }) =>
      bodiesHoldingAWorker(source(file), fn).flatMap(({ waits }) => waits.map((call) => `${file}::${fn}: ${call}`)),
    );

    const handsOnElsewhere = NEVER_WAIT_ON_A_WORKER.filter(({ file, fn }) =>
      functionBodies(source(file), fn).some((own) => HANDS_ON.test(codeOnly(own))),
    ).map(({ file, fn }) => `${file}::${fn}`);

    expect(stale, 'these hand the worker on, or are no `(async)` command on a plain fn; drop them from the list').toEqual([]);
    expect(handsOnElsewhere, 'a listed name covers every body of its command, and one of these hands on: drop the name').toEqual([]);
    expect(contradicted, 'a command that waits hands its worker on').toEqual([]);
  });

  it('tells a body that hands on from one that does not, and reads what the second waits on', () => {
    const handsOn = [
      '#[tauri::command(async)]',
      'pub fn read(path: String) -> Result<String, String> {',
      '    crate::blocking::in_place(|| fs::read_to_string(path).map_err(|err| err.to_string()))',
      '}',
    ].join('\n');
    const holds = handsOn.replace('crate::blocking::in_place(|| ', '// in_place( only in a comment\n    (').replace('to_string()))', 'to_string())');

    const builtPerPlatform = [
      holds.replace('#[tauri::command(async)]', '#[cfg(not(windows))]\n#[tauri::command(async)]'),
      '#[cfg(windows)]',
      '#[tauri::command(async)]',
      'pub fn read(_path: String) -> Result<String, String> {',
      '    Err(UNSUPPORTED.into())',
      '}',
    ].join('\n');

    expect(bodiesHoldingAWorker(handsOn, 'read')).toEqual([]);
    expect(bodiesHoldingAWorker(handsOn.replace('in_place(', 'in_place_to_the_end('), 'read')).toEqual([]);
    expect(bodiesHoldingAWorker(holds, 'read')).toEqual([{ waits: ['read waits on the disk'] }]);
    expect(bodiesHoldingAWorker(builtPerPlatform, 'read')).toEqual([{ waits: ['read waits on the disk'] }]);
  });
});

describe('the main-thread detector', () => {
  it('reads every command of a file, async or not, between attributes and comments', () => {
    const body = [
      '#[tauri::command]',
      'pub fn plain() {}',
      '#[tauri::command(async)]',
      'pub(crate) fn spawned() {}',
      '#[tauri::command]',
      '#[allow(clippy::too_many_arguments)]',
      '// a note',
      'pub async fn awaited() {}',
    ].join('\n');

    expect(commandsOf('example.rs', body)).toEqual({
      attributes: 3,
      commands: [
        { file: 'example.rs', fn: 'plain', sync: true, onWorker: false },
        { file: 'example.rs', fn: 'spawned', sync: false, onWorker: true },
        { file: 'example.rs', fn: 'awaited', sync: false, onWorker: false },
      ],
    });
  });

  it('finds a wait in a helper of the same file and ignores one named only in a string or comment', () => {
    const body = [
      '#[tauri::command]',
      'pub(crate) fn send(sessions: State<\'_, Sessions>, line: String) -> Result<(), String> {',
      '    // write_all( and fs:: in a comment, "Command::new(" in a string, and a brace: \'{\'',
      '    sessions.send_line(&line)',
      '}',
      '',
      'impl Sessions {',
      '    fn send_line(&self, line: &str) -> Result<(), String> {',
      '        let mut stdin = self.stdin.lock().unwrap();',
      '        stdin.write_all(line.as_bytes()).map_err(|err| format!("write-failed:{err}"))',
      '    }',
      '}',
    ].join('\n');

    expect(blockingCallsOf(body, 'send')).toEqual(['send_line waits on a stream']);
    expect(blockingCallsOf(body.replace('stdin.write_all(line.as_bytes())', 'Ok::<_, String>(line)'), 'send')).toEqual([]);
  });
});

it.each([
  ['#[tauri::command]\npub async fn wait()', '#[tauri::command(async)]'],
  ['#[tauri::command(async)]\npub fn wait()', '#[tauri::command(async)]'],
  ['#[tauri::command]\npub fn wait()', '#[tauri::command]'],
  ['#[tauri::command]\npub(crate) async fn wait()', '#[tauri::command(async)]'],
  ['pub async fn wait()', null],
])('classifies native command dispatch from %s', (body, expected) => {
  expect(commandAttributeOf(body, 'wait')).toBe(expected);
});
