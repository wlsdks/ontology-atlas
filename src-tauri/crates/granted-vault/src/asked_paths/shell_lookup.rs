//! Whether a shell command an agent asks to run only looks inside the open folder's project: a
//! chain of known read-only programs whose every path stays inside the code folder or the vault
//! and names nothing the one-file rule would ask about. Anything it cannot read for certain asks.

use confined_files::composed_name;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};

use super::{
    is_hidden_or_control, ordinary_name, resolve_for_comparison, secret_word_in_file_name,
};

mod claude_code;
mod git_forms;

/// Longer commands are scripts, not a look around.
const COMMAND_MAX_CHARS: usize = 2_000;

/// Programs that read and print and cannot write or start another program, each with the only
/// flags it takes here. An allow-list, because both macOS and GNU tools accept a long flag cut to
/// any unambiguous start (`grep --recur`, `sort --compress-prog`). None walks a folder's text.
const READ_ONLY_PROGRAMS: &[Program] = &[
    Program {
        name: "ls",
        short: "1aAlhRtrSdFpGgoni",
        long: &["--color"],
        ..LOOKS
    },
    Program {
        name: "cat",
        short: "benstuv",
        ..PRINTS
    },
    Program {
        name: "head",
        short: "nc",
        valued: "nc",
        long: &["--lines", "--bytes"],
        numeric: true,
        ..PRINTS
    },
    Program {
        name: "tail",
        short: "ncr",
        valued: "nc",
        long: &["--lines", "--bytes"],
        numeric: true,
        ..PRINTS
    },
    Program {
        name: "wc",
        short: "lwcm",
        ..LOOKS
    },
    Program {
        name: "stat",
        short: "fxs",
        valued: "f",
        ..LOOKS
    },
    Program {
        name: "du",
        short: "shcakd",
        valued: "d",
        ..LOOKS
    },
    Program {
        name: "pwd",
        short: "LP",
        ..LOOKS
    },
    Program {
        name: "grep",
        ..GREP
    },
    Program {
        name: "egrep",
        ..GREP
    },
    Program {
        name: "fgrep",
        ..GREP
    },
    // find's flags are whole single-dash words.
    Program {
        name: "find",
        long: &[
            "-name",
            "-iname",
            "-path",
            "-ipath",
            "-type",
            "-maxdepth",
            "-mindepth",
            "-not",
            "-o",
            "-or",
            "-a",
            "-and",
            "-print",
            "-print0",
            "-size",
            "-mtime",
            "-mmin",
            "-newer",
            "-empty",
            "-regex",
            "-iregex",
            "-prune",
            "-depth",
        ],
        ..LOOKS
    },
    Program {
        name: "tree",
        short: "adfFsDCnJiALIP",
        valued: "LIP",
        long: &["--noreport", "--dirsfirst"],
        ..LOOKS
    },
    Program {
        name: "file",
        short: "bi",
        long: &["--brief", "--mime", "--mime-type"],
        ..LOOKS
    },
    Program {
        name: "sort",
        short: "nrubfhVkt",
        valued: "kt",
        ..PRINTS
    },
    Program {
        name: "git",
        ..LOOKS
    },
];

const GREP: Program = Program {
    short: "nilcvwxoEFHhsqABCme",
    valued: "ABCme",
    long: &[
        "--line-number",
        "--ignore-case",
        "--count",
        "--files-with-matches",
        "--files-without-match",
        "--invert-match",
        "--word-regexp",
        "--line-regexp",
        "--only-matching",
        "--extended-regexp",
        "--fixed-strings",
        "--no-filename",
        "--with-filename",
        "--color",
        "--colour",
        "--max-count",
        "--context",
        "--after-context",
        "--before-context",
        "--regexp",
    ],
    numeric: true,
    ..PRINTS
};

/// A program that prints names and sizes, never a file's text.
const LOOKS: Program = Program {
    name: "",
    short: "",
    valued: "",
    long: &[],
    numeric: false,
    prints_text: false,
};

const PRINTS: Program = Program {
    prints_text: true,
    ..LOOKS
};

struct Program {
    name: &'static str,
    /// Single-letter flags, which may be clustered (`-la`).
    short: &'static str,
    /// Letters of `short` that take a value, attached (`-n20`) or as the next word.
    valued: &'static str,
    /// Whole flags, matched exactly before any `=`.
    long: &'static [&'static str],
    /// Takes `-<number>` (`head -20`).
    numeric: bool,
    /// Prints file text, so a wildcard or a folder would hand it the secret files in it.
    prints_text: bool,
}

/// Of Git only `rev-parse` of plain names, with these flags. All else may start what the settings of a
/// repository name (`git log` its GPG program, `rev-parse HEAD:x` a way to fetch), and which repository the
/// agent's shell stands in is not known.
const GIT_REV_PARSE_FLAGS: &[&str] = &[
    "--show-toplevel",
    "--abbrev-ref",
    "--short",
    "--verify",
    "--is-inside-work-tree",
    "--show-prefix",
    "--show-cdup",
];

const SHA1_HEX_LENGTH: usize = 40;

/// Redirections a command may carry: they only drop or merge error output.
const HARMLESS_REDIRECTS: &[&str] = &["2>/dev/null", "2>&1"];

struct Word {
    text: String,
    quotes: Quotes,
    /// A `*`, `?` or `[` outside quotes, which the shell expands against the folder.
    expands: bool,
    /// Starts with `~` outside quotes, which the shell turns into the home folder.
    home: bool,
    /// A `>` outside quotes.
    redirects: bool,
}

/// In quotes `2>&1` is a name and no redirection.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Quotes {
    None,
    Somewhere,
}

/// Which commands pass.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlainCommands {
    /// Those that cannot start another program, whatever the person's settings say.
    ThatNeverStartAnother,
    /// Beside them those that Claude Code runs without a question where nobody told it to ask
    /// (<https://code.claude.com/docs/en/permissions#read-only-commands>), as far as they are told apart
    /// here. Its forms of Git may start what the person's own Git settings name, as they do in any
    /// terminal of theirs.
    ThatClaudeCodeRunsUnasked,
}

/// `roots` are the absolute folders the agent may read; `base` is the folder the command runs in.
pub fn is_read_only_lookup(
    roots: &[&Path],
    base: &Path,
    command: &str,
    passes: PlainCommands,
) -> bool {
    if command.chars().count() > COMMAND_MAX_CHARS
        || command
            .chars()
            .any(|c| is_hidden_or_control(c) || is_unsplit_space(c))
        || (passes == PlainCommands::ThatNeverStartAnother && command.contains(['$', '`', '\\']))
    {
        return false;
    }
    let roots: Option<Vec<PathBuf>> = roots
        .iter()
        .map(|root| resolve_for_comparison(root))
        .collect();
    let Some(roots) = roots else {
        return false;
    };
    if roots.is_empty()
        || !roots
            .iter()
            .all(|root| root.is_absolute() && root.parent().is_some())
    {
        return false;
    }
    if !base.is_absolute() || !path_reads(&roots, base, false, true) {
        return false;
    }
    let Some(stages) = split_stages(command) else {
        return false;
    };
    let runs_git = |stage: &Vec<Word>| stage.first().is_some_and(|name| name.text == "git");
    if stages.iter().any(runs_git) && !is_the_agent_s_own_repository(&roots, base) {
        return false;
    }
    match passes {
        PlainCommands::ThatNeverStartAnother => {
            let holds_no_redirect =
                |stage: &Vec<Word>| stage.iter().all(|word| !word.text.contains('>'));
            stages
                .iter()
                .all(|stage| holds_no_redirect(stage) && stage_reads(&roots, base, stage))
        }
        PlainCommands::ThatClaudeCodeRunsUnasked => claude_code::all_read(&roots, base, &stages),
    }
}

/// Whether the repository Git finds from `base` lies in a folder the agent was given, whole, and its files name
/// nothing that a read would start.
fn is_the_agent_s_own_repository(roots: &[PathBuf], base: &Path) -> bool {
    let Some(base) = resolve_for_comparison(base) else {
        return false;
    };
    let holds_one = |folder: &&Path| {
        [".git", "HEAD"]
            .iter()
            .any(|name| std::fs::symlink_metadata(folder.join(name)).is_ok())
    };
    let nearest = base.ancestors().find(holds_one);
    nearest.is_some_and(|folder| {
        roots.iter().any(|root| root == folder) && hardened_git::only_reads_here(folder)
    })
}

/// A space that no shell ends a word at, so that `a\u{A0}b` names one file.
fn is_unsplit_space(c: char) -> bool {
    c.is_whitespace() && c != ' '
}

/// Splits at `|`, `||`, `&&` and `;` outside quotes. None for an unbalanced quote, a background
/// `&`, a redirection other than the harmless ones, or any other operator.
fn split_stages(command: &str) -> Option<Vec<Vec<Word>>> {
    let mut stages: Vec<Vec<Word>> = vec![Vec::new()];
    let mut current: Option<Word> = None;
    let mut quote: Option<char> = None;
    let mut chars = command.chars().peekable();
    let finish = |current: &mut Option<Word>, stages: &mut Vec<Vec<Word>>| {
        if let Some(word) = current.take() {
            stages.last_mut().expect("one stage").push(word);
        }
    };
    while let Some(c) = chars.next() {
        if let Some(open) = quote {
            if c == open {
                quote = None;
                continue;
            }
            // Within double quotes the shell still reads these.
            let is_read = matches!(c, '$' | '`')
                || c == '\\' && matches!(chars.peek(), Some('$' | '`' | '"' | '\\'));
            if open == '"' && is_read {
                return None;
            }
            current.get_or_insert_with(empty_word).text.push(c);
            continue;
        }
        match c {
            '\'' | '"' => {
                quote = Some(c);
                current.get_or_insert_with(empty_word).quotes = Quotes::Somewhere;
            }
            ' ' => finish(&mut current, &mut stages),
            '|' | ';' => {
                if chars.peek() == Some(&c) {
                    chars.next();
                }
                finish(&mut current, &mut stages);
                stages.push(Vec::new());
            }
            '&' => {
                if chars.peek() != Some(&'&') {
                    let word = current.get_or_insert_with(empty_word);
                    // `2>&1` keeps its `&`; a lone `&` would run the command in the background.
                    if word.text != "2>" || !word.redirects {
                        return None;
                    }
                    word.text.push(c);
                    continue;
                }
                chars.next();
                finish(&mut current, &mut stages);
                stages.push(Vec::new());
            }
            '<' | '(' | ')' | '{' | '}' | '!' | '#' | '$' | '`' | '\\' | '^' => return None,
            // zsh puts the whole path of a program in place of `=name`.
            '=' if current.is_none() => return None,
            // Some shells take a home folder within a word too, behind `=` or `:`.
            '~' if current
                .as_ref()
                .is_some_and(|word| word.text.ends_with(['=', ':'])) =>
            {
                return None;
            }
            _ => {
                let word = current.get_or_insert_with(empty_word);
                if matches!(c, '*' | '?' | '[') {
                    word.expands = true;
                }
                if c == '>' {
                    word.redirects = true;
                }
                if c == '~' && word.text.is_empty() {
                    word.home = true;
                }
                word.text.push(c);
            }
        }
    }
    if quote.is_some() {
        return None;
    }
    finish(&mut current, &mut stages);
    let is_harmless = |word: &Word| HARMLESS_REDIRECTS.contains(&word.text.as_str());
    let is_a_name = |word: &Word| word.quotes == Quotes::Somewhere && is_harmless(word);
    if stages.iter().flatten().any(is_a_name) {
        return None;
    }
    let stages: Vec<Vec<Word>> = stages
        .into_iter()
        .map(|stage| {
            stage
                .into_iter()
                .filter(|word| !is_harmless(word))
                .collect::<Vec<Word>>()
        })
        .collect();
    // An operator with nothing on one side (`ls |`, `; ls`) is not a command this reads.
    if stages.iter().any(Vec::is_empty) || stages.iter().flatten().any(|word| word.redirects) {
        return None;
    }
    Some(stages)
}

fn empty_word() -> Word {
    Word {
        text: String::new(),
        quotes: Quotes::None,
        expands: false,
        home: false,
        redirects: false,
    }
}

fn stage_reads(roots: &[PathBuf], base: &Path, stage: &[Word]) -> bool {
    let Some((name, arguments)) = stage.split_first() else {
        return false;
    };
    if name.expands || name.home {
        return false;
    }
    let Some(program) = READ_ONLY_PROGRAMS.iter().find(|p| p.name == name.text) else {
        return false;
    };
    let arguments = if program.name == "git" {
        let Some(rest) = git_read_arguments(arguments) else {
            return false;
        };
        rest
    } else {
        arguments
    };
    let folder_allowed = !program.prints_text;
    arguments.iter().all(|word| {
        if !word.text.starts_with('-') {
            let may_expand = !program.prints_text && !may_become_a_flag(&word.text);
            return (may_expand || !word.expands)
                && argument_reads(
                    roots,
                    base,
                    &word.text,
                    word.expands,
                    word.home,
                    folder_allowed,
                );
        }
        let (flag, value) = match word.text.split_once('=') {
            Some((flag, value)) => (flag, Some(value)),
            None => (word.text.as_str(), None),
        };
        // Git's flags were judged already.
        let allowed = if program.name == "git" {
            true
        } else if flag.starts_with("--") || program.short.is_empty() {
            program.long.contains(&flag)
        } else {
            value.is_none() && short_flags_allowed(program, flag)
        };
        allowed
            && value.is_none_or(|value| {
                argument_reads(roots, base, value, word.expands, false, folder_allowed)
            })
    })
}

/// A file may be named `-delete`, and the shell puts its name where `*` stands. The names are not looked at,
/// as the agent's shell may stand in another folder.
fn may_become_a_flag(pattern: &str) -> bool {
    pattern.starts_with(['*', '?', '['])
}

/// A cluster of short flags (`-la`), a number where the program takes one (`-20`), or a valued
/// letter with its value attached (`-n20`), which may not hide a path (`-f/etc/key`).
fn short_flags_allowed(program: &Program, flag: &str) -> bool {
    let Some(letters) = flag.strip_prefix('-') else {
        return false;
    };
    if letters.is_empty() {
        return false;
    }
    if program.numeric && letters.chars().all(|c| c.is_ascii_digit()) {
        return true;
    }
    for (index, letter) in letters.char_indices() {
        if !program.short.contains(letter) {
            return false;
        }
        if program.valued.contains(letter) {
            let value = &letters[index + letter.len_utf8()..];
            // `tree` reads on after the value: `-L1o name` writes a file.
            return match (program.name, letter) {
                ("tree", 'L') => value.bytes().all(|byte| byte.is_ascii_digit()),
                ("tree", _) => value.is_empty(),
                _ => !value.contains('/'),
            };
        }
    }
    true
}

/// The words after `git [--no-pager] rev-parse`, or None for any other use of Git.
fn git_read_arguments(arguments: &[Word]) -> Option<&[Word]> {
    let start = usize::from(arguments.first()?.text == "--no-pager");
    let (subcommand, rest) = arguments.get(start..)?.split_first()?;
    let is_allowed = |word: &Word| {
        let flag = word.text.split('=').next().unwrap_or_default();
        GIT_REV_PARSE_FLAGS.contains(&flag) || is_plain_name(&word.text)
    };
    (subcommand.text == "rev-parse" && rest.iter().all(is_allowed)).then_some(rest)
}

/// A branch, a tag or a whole hash, with nothing that has Git open an object: it does so to choose between two
/// that a shortened hash may stand for.
fn is_plain_name(revision: &str) -> bool {
    let is_plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '_' | '-');
    revision.starts_with(|c: char| c.is_ascii_alphanumeric())
        && revision.chars().all(is_plain)
        && !revision.contains("..")
        && (revision.len() >= SHA1_HEX_LENGTH
            || !revision.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

/// Every word is judged as a path: a search pattern read as one stays inside the folder unless it
/// names a root, home or secret, which only costs a card.
fn argument_reads(
    roots: &[PathBuf],
    base: &Path,
    text: &str,
    expands: bool,
    home: bool,
    folder_allowed: bool,
) -> bool {
    if home || text.is_empty() {
        return !home;
    }
    // The kernel follows a link before `..` (`docs/../x` leaves through a linked `docs`), and the
    // agent's shell may have moved below `base`, so `..` asks wherever it stands.
    if Path::new(text)
        .components()
        .any(|part| part == Component::ParentDir)
    {
        return false;
    }
    let path = if Path::new(text).is_absolute() {
        PathBuf::from(text)
    } else {
        base.join(text)
    };
    path_reads(roots, &path, expands, folder_allowed)
}

/// Inside a root after `..` and links resolve, with every name below it ordinary. A name the
/// shell expands may match a dot file, so it may not start with `.`, and the secret words are
/// read in it as in a file name.
fn path_reads(roots: &[PathBuf], path: &Path, expands: bool, folder_allowed: bool) -> bool {
    let Some(lexical) = normalize(path) else {
        return false;
    };
    let Some(root) = roots.iter().find(|root| lexical.starts_with(root)) else {
        return false;
    };
    let names: Vec<String> = lexical.strip_prefix(root).map_or_default(|below| {
        below
            .components()
            .map(|part| part.as_os_str().to_string_lossy().into_owned())
            .collect()
    });
    if names.iter().any(|name| !ordinary_name(name)) {
        return false;
    }
    if expands
        && names.iter().filter(|name| is_wildcard(name)).any(|name| {
            name.starts_with('.')
                || secret_word_in_file_name(&name.replace(['*', '?', '[', ']'], "."))
        })
    {
        return false;
    }
    let literal: PathBuf = {
        let mut kept = root.clone();
        for name in names
            .iter()
            .take_while(|name| !expands || !is_wildcard(name))
        {
            kept.push(name);
        }
        kept
    };
    let Some(resolved) = resolve_for_comparison(&literal) else {
        return false;
    };
    if !roots.iter().any(|root| resolved.starts_with(root)) {
        return false;
    }
    if expands && !every_expansion_stays_inside(roots, root, &names) {
        return false;
    }
    let is_folder = resolved.is_dir();
    if is_folder && !folder_allowed {
        return false;
    }
    // A link may land on a secret-looking name inside a root.
    let landed = resolved.file_name().map(|name| name.to_string_lossy());
    let last_names = names
        .last()
        .map(String::as_str)
        .into_iter()
        .chain(landed.as_deref());
    if !is_folder && last_names.into_iter().any(secret_word_in_file_name) {
        return false;
    }
    roots
        .iter()
        .find_map(|root| resolved.strip_prefix(root).ok())
        .is_some_and(|below| {
            below
                .components()
                .all(|part| ordinary_name(&part.as_os_str().to_string_lossy()))
        })
}

/// Resolves `.` and `..` by name; None when `..` climbs past the filesystem root.
fn normalize(path: &Path) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::RootDir | Component::Prefix(_) => out.push(part.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() || out.as_os_str().is_empty() {
                    return None;
                }
            }
            Component::Normal(name) => out.push(name),
        }
    }
    out.is_absolute().then_some(out)
}

// The fixture writes Unix commands and links; a Windows path's `\` always asks.
#[cfg(test)]
#[cfg(unix)]
mod tests;

/// More matches than this are a sweep over the project, not a look around.
const EXPANSION_MAX_MATCHES: usize = 10_000;

fn is_wildcard(name: &str) -> bool {
    name.contains(['*', '?', '['])
}

/// Whether every path the shell may put in place of `names`, below `root`, leads into `roots`. It
/// looks for the links that leave them, since a wildcard names a link without spelling it.
fn every_expansion_stays_inside(roots: &[PathBuf], root: &Path, names: &[String]) -> bool {
    let leads_inside = |path: &Path| {
        resolve_for_comparison(path)
            .is_some_and(|resolved| roots.iter().any(|root| resolved.starts_with(root)))
    };
    let mut matched_paths = vec![root.to_path_buf()];
    for name in names {
        if !is_wildcard(name) {
            for path in &mut matched_paths {
                path.push(name);
            }
            if !matched_paths.iter().all(|path| leads_inside(path)) {
                return false;
            }
            continue;
        }
        // zsh walks every folder below `**`.
        if name.contains("**") {
            return false;
        }
        let mut matched_entries = Vec::new();
        for folder in &matched_paths {
            let entries = match std::fs::read_dir(folder) {
                Ok(entries) => entries,
                Err(error)
                    if matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) =>
                {
                    continue;
                }
                Err(_) => return false,
            };
            for entry in entries {
                let Ok(entry) = entry else { return false };
                if !may_match(name, &entry.file_name().to_string_lossy()) {
                    continue;
                }
                let path = entry.path();
                let may_be_a_link = entry.file_type().map_or(true, |kind| kind.is_symlink());
                if matched_entries.len() == EXPANSION_MAX_MATCHES
                    || may_be_a_link && !leads_inside(&path)
                {
                    return false;
                }
                matched_entries.push(path);
            }
        }
        matched_paths = matched_entries;
    }
    true
}

/// Whether a shell may expand `pattern` to `name`, whatever its options say of case and of names that
/// start with a dot. Shells read `[…]` in their own ways, so a pattern that holds one may match anything. A letter outside ASCII is compared in every way one reads it: as
/// it is written, composed (zsh on a Mac), and by its bytes (any shell in the C locale).
fn may_match(pattern: &str, name: &str) -> bool {
    if pattern.contains('[') {
        return true;
    }
    let (pattern, name) = (&*pattern.to_lowercase(), &*name.to_lowercase());
    if pattern.is_ascii() && name.is_ascii() {
        return matches_letters(pattern.chars(), name.chars());
    }
    let as_letters = |text: &str| text.bytes().map(char::from).collect::<String>();
    matches_letters(pattern.chars(), name.chars())
        || matches_letters(composed_name(pattern).chars(), composed_name(name).chars())
        || matches_letters(as_letters(pattern).chars(), as_letters(name).chars())
}

/// Whether `pattern`, of letters, `*` and `?`, matches the whole of `name`.
fn matches_letters(pattern: impl Iterator<Item = char>, name: impl Iterator<Item = char>) -> bool {
    let name: Vec<char> = name.collect();
    // `matches[n]`: the pattern read so far matches the first `n` characters of the name.
    let mut matches: Vec<bool> = std::iter::once(true)
        .chain(name.iter().map(|_| false))
        .collect();
    for symbol in pattern {
        matches = match symbol {
            '*' => matches
                .iter()
                .scan(false, |reached, matched| {
                    *reached |= matched;
                    Some(*reached)
                })
                .collect(),
            _ => std::iter::once(false)
                .chain(
                    matches
                        .iter()
                        .zip(&name)
                        .map(|(matched, letter)| *matched && (symbol == '?' || symbol == *letter)),
                )
                .collect(),
        };
    }
    matches.last().is_some_and(|matched| *matched)
}
