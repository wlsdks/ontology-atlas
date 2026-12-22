//! Which files a command certainly opened, from its words alone: a literal path given to one of
//! `OPENERS`. Whatever leaves a doubt (a variable, a wildcard, a loop, a heredoc, a folder, an
//! option not known here) makes the whole command name none: a file missed costs a light, a file
//! guessed would be a lie. Pure: no path is looked up, so the caller keeps only tracked files and
//! drops those of a step that failed.

#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};

use super::{
    BLOCK_WORDS, INPUT_MAX_BYTES, LEAD_IN, LOOPS, Operator, RedirectKind, Token, WRAPPERS,
    is_assignment, mask_secrets, tokenize, value_of, without_wrappers,
};
use crate::work_status::tracked_files::Act;

/// The most files one step names.
pub(crate) const FILES_MAX: usize = 20;

/// A path as the command gave it, from its folder on; not looked up, so it may be no file at all.
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct NamedFile {
    pub(crate) path: PathBuf,
    /// `Change`: the program writes it.
    pub(crate) act: Act,
}

/// A program that opens the files it is given, and the options known to leave that certain.
struct Opener {
    name: &'static str,
    /// Its first operand is a pattern or a script, unless an option gave one.
    script_first: bool,
    flags: &'static str,
    /// Short options that take a value.
    valued: &'static str,
    long_flags: &'static [&'static str],
    /// Long options that take the next word when no `=` gives their value.
    long_valued: &'static [&'static str],
}

const OPENERS: &[Opener] = &[
    Opener {
        name: "cat",
        script_first: false,
        flags: "benstuvAET",
        valued: "",
        long_flags: &["number"],
        long_valued: &[],
    },
    Opener {
        name: "head",
        script_first: false,
        flags: "qv0123456789",
        valued: "nc",
        long_flags: &["quiet"],
        long_valued: &["lines", "bytes"],
    },
    Opener {
        name: "tail",
        script_first: false,
        flags: "qvrfF0123456789",
        valued: "ncb",
        long_flags: &["quiet", "follow"],
        long_valued: &["lines", "bytes"],
    },
    Opener {
        name: "nl",
        script_first: false,
        flags: "p",
        valued: "bdfhilnsvw",
        long_flags: &[],
        long_valued: &[],
    },
    Opener {
        name: "wc",
        script_first: false,
        flags: "clmwL",
        valued: "",
        long_flags: &["lines", "words", "bytes", "chars"],
        long_valued: &[],
    },
    Opener {
        name: "sed",
        script_first: true,
        flags: "nErsuz",
        valued: "e",
        long_flags: &["quiet", "silent", "regexp-extended"],
        long_valued: &["expression"],
    },
    Opener {
        name: "grep",
        script_first: true,
        flags: "EFGPHILRUZabchilnoqrsvwxyz0123456789",
        valued: "eABCm",
        long_flags: &[
            "color",
            "count",
            "extended-regexp",
            "files-with-matches",
            "fixed-strings",
            "ignore-case",
            "invert-match",
            "line-number",
            "no-filename",
            "only-matching",
            "recursive",
            "with-filename",
            "word-regexp",
        ],
        long_valued: &[
            "after-context",
            "before-context",
            "context",
            "max-count",
            "regexp",
        ],
    },
    Opener {
        name: "rg",
        script_first: true,
        flags: "FHILNPSUcilnopqsuvwx.",
        valued: "eABCMjmr",
        long_flags: &[
            "case-sensitive",
            "count",
            "count-matches",
            "files-with-matches",
            "fixed-strings",
            "heading",
            "hidden",
            "ignore-case",
            "invert-match",
            "line-number",
            "multiline",
            "no-filename",
            "no-heading",
            "no-ignore",
            "no-line-number",
            "only-matching",
            "smart-case",
            "trim",
            "vimgrep",
            "with-filename",
            "word-regexp",
        ],
        long_valued: &[
            "after-context",
            "before-context",
            "color",
            "context",
            "max-columns",
            "max-count",
            "regexp",
            "replace",
            "sort",
            "sortr",
        ],
    },
];

/// Folders a listed program may be called from by its path.
const SYSTEM_FOLDERS: &[&str] = &["/bin/", "/usr/bin/"];
/// Words after which the shell's folder or its next command is no longer known.
const UNFOLLOWED: &[&str] = &[
    "pushd", "popd", "source", ".", "eval", "alias", "exec", "trap",
];
/// Programs that change nothing a later command depends on and do not fail.
const PRINTERS: &[&str] = &["echo", "printf", "pwd"];
/// Programs that end with 1 to say "no": Claude Code does not call that a failure, so a command
/// after one and `&&` may never have run.
const ANSWERS_NO: &[&str] = &[
    "grep", "egrep", "fgrep", "rg", "test", "[", "[[", "diff", "cmp", "find",
];

/// The files `command`, run in `folder`, certainly opened if it did not fail: at most `FILES_MAX`,
/// each once; none when any part leaves a doubt. O(length of the command).
pub(crate) fn files_opened(command: &str, folder: Option<&Path>) -> Vec<NamedFile> {
    if command.len() > INPUT_MAX_BYTES {
        return vec![];
    }
    certain_files(&tokenize(command), folder).unwrap_or_default()
}

/// `None`: something in the command leaves a doubt.
fn certain_files(tokens: &[Token], folder: Option<&Path>) -> Option<Vec<NamedFile>> {
    let mut folder = folder.map(Path::to_path_buf);
    let mut files: Vec<NamedFile> = vec![];
    let mut chains = chains(tokens)?.into_iter().peekable();
    while let Some(chain) = chains.next() {
        let is_last = chains.peek().is_none();
        // What stands after `||` may not run, and what stands before it may fail unseen.
        let mut runs = !chain.iter().any(|link| link.joined_by == Operator::Or);
        for link in chain {
            let alone = link.pipeline.len() == 1;
            for (index, command) in link.pipeline.iter().enumerate() {
                match effect_of(command, index > 0)? {
                    Effect::Folder(to) => {
                        if !(alone && runs) {
                            return None;
                        }
                        folder = Some(from_folder(folder.as_deref(), to)?);
                    }
                    Effect::Files(named) if runs && !hides_errors(command) => {
                        for (path, act) in named {
                            let path = from_folder(folder.as_deref(), path)?;
                            match files.iter_mut().find(|file| file.path == path) {
                                Some(file) if act == Act::Change => file.act = act,
                                Some(_) => {}
                                None => files.push(NamedFile { path, act }),
                            }
                        }
                    }
                    Effect::Files(_) | Effect::Nothing => {}
                }
            }
            runs &= link
                .pipeline
                .iter()
                .all(|command| only_sets_the_scene(command))
                || (is_last && !link.pipeline.iter().any(|command| may_answer_no(command)));
        }
    }
    files.truncate(FILES_MAX);
    Some(files)
}

/// One pipeline of a chain, and what joins it to the one before: `And` for the first.
struct Link<'a> {
    joined_by: Operator,
    pipeline: Vec<&'a [Token]>,
}

/// The command as chains one after another, each of pipelines joined by `&&` or `||`. `None` for a
/// subshell, a background command or a heredoc.
fn chains(tokens: &[Token]) -> Option<Vec<Vec<Link<'_>>>> {
    let mut chains = vec![];
    let mut chain: Vec<Link> = vec![];
    let mut joined_by = Operator::And;
    let mut pipeline = vec![];
    let mut start = 0;
    let end = Token::Newline;
    for (at, token) in tokens.iter().chain(std::iter::once(&end)).enumerate() {
        let operator = match token {
            Token::Redirect(redirect) if redirect.kind == RedirectKind::Heredoc => return None,
            Token::Word { .. } | Token::Redirect(_) => continue,
            Token::Operator(Operator::Paren | Operator::Background) => return None,
            Token::Operator(operator) => *operator,
            Token::Newline => Operator::Next,
        };
        let command = tokens.get(start..at).unwrap_or_default();
        start = at + 1;
        if command.is_empty() {
            // A line may end after `&&`, `||` or `|`; the command goes on.
            continue;
        }
        pipeline.push(command);
        if operator == Operator::Pipe {
            continue;
        }
        chain.push(Link {
            joined_by,
            pipeline: std::mem::take(&mut pipeline),
        });
        joined_by = operator;
        if operator == Operator::Next {
            chains.push(std::mem::take(&mut chain));
            joined_by = Operator::And;
        }
    }
    if !chain.is_empty() {
        chains.push(chain);
    }
    Some(chains)
}

/// What one simple command does to what is known.
enum Effect<'a> {
    /// `cd` to a literal path.
    Folder(&'a str),
    /// The paths it opens, and what it does to them.
    Files(Vec<(&'a str, Act)>),
    Nothing,
}

/// `None`: the command leaves a doubt about itself or the ones after it.
fn effect_of(command: &[Token], piped: bool) -> Option<Effect<'_>> {
    let words = words_run(command);
    let Some(first) = words.first() else {
        return Some(Effect::Nothing);
    };
    let program = literal(first)?;
    if LOOPS.contains(&program) || BLOCK_WORDS.contains(&program) || UNFOLLOWED.contains(&program) {
        return None;
    }
    let args = words.get(1..).unwrap_or_default();
    if program == "exit" {
        return None;
    }
    if program == "cd" {
        let [to] = args else {
            return None;
        };
        return literal(to)
            .filter(|to| !to.is_empty() && !to.starts_with('-'))
            .map(Effect::Folder);
    }
    if WRAPPERS.contains(&program) {
        let run = without_wrappers(command).first().and_then(value_of);
        return (run != Some("cd")).then_some(Effect::Nothing);
    }
    let name = SYSTEM_FOLDERS
        .iter()
        .find_map(|folder| program.strip_prefix(folder))
        .unwrap_or(program);
    match OPENERS.iter().find(|opener| opener.name == name) {
        Some(opener) => opener.files(args, piped).map(Effect::Files),
        None => Some(Effect::Nothing),
    }
}

/// The words of a command past its assignments.
fn words_run(command: &[Token]) -> Vec<&Token> {
    command
        .iter()
        .filter(|token| matches!(token, Token::Word { .. }))
        .skip_while(|token| is_assignment(token))
        .collect()
}

fn program_of(command: &[Token]) -> Option<&str> {
    words_run(command).first().copied().and_then(value_of)
}

fn only_sets_the_scene(command: &[Token]) -> bool {
    program_of(command)
        .is_none_or(|program| LEAD_IN.contains(&program) || PRINTERS.contains(&program))
}

/// Its messages go to a file, which an agent asks for when it expects a failure.
fn hides_errors(command: &[Token]) -> bool {
    command.iter().any(|token| {
        matches!(token, Token::Redirect(redirect) if redirect.kind == RedirectKind::Output
            && redirect.op.starts_with(['2', '&']))
    })
}

fn may_answer_no(command: &[Token]) -> bool {
    program_of(command).is_some_and(|program| ANSWERS_NO.contains(&program))
}

/// Leaves out the path, so no log line, error or panic message can carry it.
impl std::fmt::Debug for NamedFile {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("NamedFile")
            .field("act", &self.act)
            .finish_non_exhaustive()
    }
}

impl Opener {
    /// The files `args` name; `None` for an argument that leaves a doubt, a folder, or no file at
    /// all with nothing piped in, which reads a folder or waits for the keyboard.
    fn files<'a>(&self, args: &[&'a Token], piped: bool) -> Option<Vec<(&'a str, Act)>> {
        let mut args = args
            .iter()
            .map(|token| literal(token))
            .collect::<Option<Vec<&str>>>()?
            .into_iter()
            .peekable();
        let mut operands = vec![];
        let mut scripts = vec![];
        let mut act = Act::Read;
        let mut stops_early = false;
        let mut options_ended = false;
        while let Some(arg) = args.next() {
            if options_ended || arg == "-" || !arg.starts_with('-') {
                operands.push(arg);
            } else if arg == "--" {
                options_ended = true;
            } else if let Some(long) = arg.strip_prefix("--") {
                let (name, value) = long
                    .split_once('=')
                    .map_or((long, None), |(name, value)| (name, Some(value)));
                if self.long_valued.contains(&name) {
                    let value = value.or_else(|| args.next())?;
                    if matches!(name, "regexp" | "expression") {
                        scripts.push(value);
                    }
                } else if !self.long_flags.contains(&name) {
                    return None;
                }
            } else {
                for (at, flag) in arg.char_indices().skip(1) {
                    let rest = arg.get(at + flag.len_utf8()..).unwrap_or_default();
                    if self.name == "sed" && flag == 'i' {
                        act = Act::Change;
                        // BSD's sed takes the backup suffix as the next word, GNU's never does.
                        if rest.is_empty()
                            && args
                                .peek()
                                .is_some_and(|next| next.is_empty() || next.starts_with('.'))
                        {
                            args.next();
                        }
                        break;
                    }
                    if self.valued.contains(flag) {
                        let value = if rest.is_empty() { args.next()? } else { rest };
                        if flag == 'e' {
                            scripts.push(value);
                        }
                        break;
                    }
                    if !self.flags.contains(flag) {
                        return None;
                    }
                    stops_early |= self.script_first && flag == 'q';
                }
            }
        }
        let mut operands = operands.into_iter();
        if self.script_first && scripts.is_empty() {
            scripts.push(operands.next()?);
        }
        let files: Vec<&str> = operands.filter(|path| *path != "-").collect();
        stops_early |=
            self.name == "sed" && scripts.iter().any(|script| script.contains(['q', 'Q']));
        if files
            .iter()
            .any(|path| is_folder(path) || mask_secrets(path) != **path)
            || (files.is_empty() && !piped)
            || (files.len() > 1 && stops_early)
        {
            return None;
        }
        Some(files.into_iter().map(|path| (path, act)).collect())
    }
}

fn is_folder(path: &str) -> bool {
    path.is_empty() || path.ends_with('/') || matches!(path.rsplit('/').next(), Some("." | ".."))
}

fn from_folder(folder: Option<&Path>, path: &str) -> Option<PathBuf> {
    let path = Path::new(path);
    if path.is_absolute() {
        return Some(path.to_path_buf());
    }
    Some(folder?.join(path))
}

/// The word's value when the shell passes it on as written: no variable, substitution, wildcard,
/// brace or home folder in it.
fn literal(token: &Token) -> Option<&str> {
    let Token::Word { raw, value } = token else {
        return None;
    };
    let mut quote = None;
    let mut chars = raw.chars().enumerate().peekable();
    while let Some((at, c)) = chars.next() {
        match (quote, c) {
            (Some(open), c) if c == open => quote = None,
            (Some('\''), _) => {}
            (_, '\\') => {
                chars.next();
            }
            (None, '\'' | '"') => quote = Some(c),
            (_, '`') | (None, '*' | '?' | '[' | '{') => return None,
            (None, '~') if at == 0 => return None,
            (_, '$') => {
                let expands = chars.peek().is_some_and(|(_, next)| {
                    next.is_alphanumeric()
                        || "_{(@*#?!-$".contains(*next)
                        || (quote.is_none() && matches!(next, '\'' | '"'))
                });
                if expands {
                    return None;
                }
            }
            _ => {}
        }
    }
    Some(value)
}
