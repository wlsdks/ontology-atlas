//! What the commands of a chain check and write, as far as their words make it certain.

use super::{
    BLOCK_WORDS, INPUT_MAX_BYTES, LOOPS, Operator, RedirectKind, StepKind, Token, cut_bytes,
    file_name, inline_script, is_shell, kind_of, shown_command, subcommand, tokenize, value_of,
    without_wrappers,
};

#[derive(Debug, Default)]
pub(crate) struct KindsRun {
    /// One for each command that is of a kind, in their order.
    pub(crate) runs: Vec<KindRun>,
    /// The chain ends well only if each of its commands did.
    pub(crate) end_is_proof: bool,
    /// The one check prints its sum to the reader, and nothing between drops a line behind the first it keeps.
    pub(crate) sum_is_proof: bool,
    /// Its last command is a check, whose end is the end of the chain.
    pub(crate) ends_with_a_check: bool,
    pub(crate) files: OnFiles,
    /// The whole paths of the folders in which Git puts files back, where the words name them. `files` leaves these out.
    pub(crate) puts_back_in: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct KindRun {
    pub(crate) kind: StepKind,
    /// It, or a command before it, may write files, so what was written while the chain ran was there for it.
    pub(crate) edits_first: bool,
}

/// What a chain does to files that the time of no file tells, the later the more.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum OnFiles {
    #[default]
    Nothing,
    TakesAway,
    /// Git puts files back as they were, or brings in those of others.
    PutsBack,
}

/// With one of these a check lists or explains itself and checks nothing.
const ONLY_TELLS: &[&str] = &[
    "--clean",
    "--clear-cache",
    "--clearCache",
    "--co",
    "--collect-only",
    "--dry-run",
    "--env-info",
    "--fixtures",
    "--help",
    "--init",
    "--list",
    "--listFilesOnly",
    "--listTests",
    "--markers",
    "--no-run",
    "--print-config",
    "--show-config",
    "--showConfig",
    "--version",
    "-V",
    "-h",
    "-list",
];
/// These say their version at `-v`, where others say more of what they do.
const VERSION_AT_V: &[&str] = &["eslint", "oxlint", "stylelint", "tsc", "vitest", "vue-tsc"];
/// One command that runs several test programs, of which one may fail without a sum.
const OF_MANY: &[&str] = &[
    "--continue",
    "--keep-going",
    "--no-bail",
    "--no-fail-fast",
    "--recursive",
    "--workspaces",
    "-r",
    "-ws",
    "gmake",
    "lerna",
    "make",
    "nx",
    "run-many",
    "turbo",
];
const FIXES: &[&str] = &[
    "--apply",
    "--fix",
    "--fix-only",
    "--unsafe-fixes",
    "--update",
    "--update-snapshots",
    "--updateSnapshot",
    "--write",
    "-u",
];
/// These end a program that takes too long.
const LIMITS: &[&str] = &["gtimeout", "timeout"];
/// Claude Code takes an end of 1 of these for no error.
const ONE_IS_NO_ERROR: &[&str] = &["[", "diff", "egrep", "fgrep", "find", "grep", "rg", "test"];
/// None of these writes a file, save through a redirection.
const ONLY_READS: &[&str] = &[
    ".", "[", "cat", "cd", "clear", "command", "date", "diff", "du", "echo", "egrep", "export",
    "false", "fgrep", "file", "grep", "head", "ls", "nvm", "popd", "printf", "pushd", "pwd", "rg",
    "set", "sleep", "source", "stat", "tail", "test", "true", "type", "ulimit", "unset", "wc",
    "which",
];

/// What stands between one command and the next.
#[derive(Debug, Clone, Copy, Default)]
struct Joined {
    is_piped: bool,
    is_plain: bool,
}

/// O(length of the command).
pub(crate) fn kinds_run(command: &str) -> KindsRun {
    let tokens = tokenize(cut_bytes(command, INPUT_MAX_BYTES).trim());
    let commands = linked(&tokens);
    let first_words = || {
        commands
            .iter()
            .filter_map(|(one, _)| one.first().and_then(value_of))
    };
    // What a loop or a condition checks, and how often, its words do not say. What it may do to files they do.
    if first_words().any(|word| LOOPS.contains(&word)) {
        let files = commands.iter().map(|(command, _)| {
            let one = of_one(command).0;
            if one.puts_back_in.is_empty() {
                one.files
            } else {
                OnFiles::PutsBack
            }
        });
        return KindsRun {
            files: files.max().unwrap_or_default(),
            ..KindsRun::default()
        };
    }
    let hides_nothing = |token: &Token| {
        !matches!(token, Token::Newline | Token::Operator(_))
            || matches!(token, Token::Operator(Operator::And))
    };
    let is_whole = command.len() <= INPUT_MAX_BYTES;
    let mut run = KindsRun {
        end_is_proof: is_whole
            && tokens.iter().all(hides_nothing)
            && !first_words().any(|word| word == "!"),
        sum_is_proof: is_whole && !first_words().any(|word| BLOCK_WORDS.contains(&word)),
        ..KindsRun::default()
    };
    let mut has_written = false;
    let mut is_piped = false;
    let mut went_to: Option<&str> = None;
    let runs_in_order = tokens.iter().all(hides_nothing);
    for (at, (command, joined)) in commands.iter().enumerate() {
        let (one, writes) = of_one(command);
        if !one.runs.is_empty() {
            let from_here = commands.get(at..).unwrap_or_default();
            run.sum_is_proof &= one.sum_is_proof && shows_the_end(from_here);
        }
        run.end_is_proof &= one.end_is_proof;
        run.ends_with_a_check = one.ends_with_a_check;
        let keeps_a_log = is_piped && command.first().and_then(value_of) == Some("tee");
        is_piped = joined.is_piped;
        // What is written behind a check was not there for it.
        if writes && !keeps_a_log {
            run.runs.iter_mut().for_each(|run| run.edits_first = false);
        }
        run.runs.extend(one.runs.into_iter().map(|run| KindRun {
            edits_first: run.edits_first || has_written,
            ..run
        }));
        let folder = folder_of(command, went_to).filter(|_| one.files == OnFiles::PutsBack);
        run.puts_back_in.extend(one.puts_back_in);
        match folder {
            Some(folder) => run.puts_back_in.push(folder),
            None => run.files = run.files.max(one.files),
        }
        if command.first().and_then(value_of) == Some("cd") {
            let to = command.get(1).and_then(value_of);
            went_to = to.filter(|to| runs_in_order && is_whole_path(to));
        }
        has_written |= writes;
    }
    run.sum_is_proof &= run.runs.len() == 1;
    run
}

/// Each command with what joins it to the next one.
fn linked(tokens: &[Token]) -> Vec<(Vec<Token>, Joined)> {
    let mut commands: Vec<(Vec<Token>, Joined)> = Vec::new();
    let mut is_open = false;
    for token in tokens {
        let operator = match token {
            Token::Operator(operator) => Some(*operator),
            Token::Newline => None,
            _ => {
                if !is_open {
                    let plain = Joined {
                        is_piped: false,
                        is_plain: true,
                    };
                    commands.push((Vec::new(), plain));
                    is_open = true;
                }
                if let Some((command, _)) = commands.last_mut() {
                    command.push(token.clone());
                }
                continue;
            }
        };
        is_open = false;
        if let Some((_, joined)) = commands.last_mut() {
            joined.is_piped |= operator == Some(Operator::Pipe);
            joined.is_plain &= !matches!(operator, Some(Operator::Background | Operator::Paren));
        }
    }
    commands
}

/// Whether the last lines that the first of `commands` prints are among those that come back.
fn shows_the_end(commands: &[(Vec<Token>, Joined)]) -> bool {
    let is_plain = commands.iter().all(|(_, joined)| joined.is_plain);
    let piped = commands.iter().take_while(|(_, joined)| joined.is_piped);
    let filters = commands.iter().skip(1).take(piped.count());
    is_plain
        && filters.map(|(command, _)| command).all(|filter| {
            let mut words = filter.iter().filter_map(value_of);
            match words.next().map(file_name) {
                Some("cat" | "tee") => true,
                // Bytes may begin within the line of the sum.
                Some("tail") => !words.any(|word| word.starts_with("-c") || word == "-r"),
                _ => false,
            }
        })
}

/// What one command does, and whether it may write files.
fn of_one(command: &[Token]) -> (KindsRun, bool) {
    let after_marks = command
        .iter()
        .skip_while(|token| value_of(token).is_some_and(|word| BLOCK_WORDS.contains(&word)));
    let wrapped: Vec<Token> = after_marks.cloned().collect();
    let runs = without_wrappers(&wrapped);
    let wrappers = wrapped.len().saturating_sub(runs.len());
    let has_a_limit = wrapped.iter().take(wrappers).filter_map(value_of);
    let has_a_limit = has_a_limit
        .map(file_name)
        .any(|word| LIMITS.contains(&word));
    let program = file_name(runs.first().and_then(value_of).unwrap_or_default());
    let script = inline_script(program, runs.get(1..).unwrap_or_default());
    if let Some(script) = script.filter(|_| is_shell(program)) {
        return (kinds_run(script), true);
    }
    let shown = shown_command(runs);
    let has = |listed: &[&str]| shown.values.iter().any(|word| listed.contains(&&**word));
    let only_tells = has(ONLY_TELLS)
        || (has(&["-v"]) && has(VERSION_AT_V))
        || (has(&["vitest"]) && has(&["list", "init"]));
    let kind = kind_of(&shown.values).filter(|_| shown.script_lines.is_none() && !only_tells);
    let is_check = matches!(
        kind,
        Some(
            StepKind::Test
                | StepKind::BrowserTest
                | StepKind::RustTest
                | StepKind::Typecheck
                | StepKind::Lint
        )
    );
    let args = shown.values.get(1..).unwrap_or_default();
    let writes = writes_a_redirection(runs)
        || if is_check {
            has(FIXES)
        } else {
            !ONLY_READS.contains(&program) && !git_only_reads(program, args)
        };
    // Cargo prints a sum for each crate, and the limit may have come before the last.
    let may_lack_sums = has_a_limit && kind == Some(StepKind::RustTest);
    let run = KindsRun {
        runs: kind
            .map(|kind| KindRun {
                kind,
                edits_first: writes,
            })
            .filter(|_| is_check)
            .into_iter()
            .collect(),
        // A script that is not there passes with `--if-present`.
        end_is_proof: !(has(&["--if-present"])
            || (!is_check && ONE_IS_NO_ERROR.contains(&program))),
        sum_is_proof: !has(OF_MANY) && !may_lack_sums,
        ends_with_a_check: is_check,
        files: on_files(program, args),
        puts_back_in: Vec::new(),
    };
    (run, writes)
}

fn writes_a_redirection(command: &[Token]) -> bool {
    command.iter().any(|token| match token {
        Token::Redirect(to) => {
            to.kind == RedirectKind::Output
                && to
                    .target
                    .as_ref()
                    .is_some_and(|(_, file)| file != "/dev/null")
        }
        _ => false,
    })
}

const GIT_WITH_A_VALUE: &[&str] = &["-C", "-c", "--git-dir", "--work-tree"];

fn git_only_reads(program: &str, args: &[String]) -> bool {
    program == "git"
        && subcommand(args, GIT_WITH_A_VALUE).is_some_and(|(_, sub)| {
            matches!(
                sub,
                "add"
                    | "branch"
                    | "commit"
                    | "diff"
                    | "fetch"
                    | "log"
                    | "push"
                    | "rev-parse"
                    | "show"
                    | "status"
            )
        })
}

/// The whole path of the folder in which a Git command works, behind a `cd` into `went_to`; `None` where its words
/// leave that open.
fn folder_of(command: &[Token], went_to: Option<&str>) -> Option<String> {
    let words: Vec<&str> = command.iter().filter_map(value_of).collect();
    let (folder, rest) = match words.as_slice() {
        ["git", "-C", folder, rest @ ..] => (Some(*folder), rest),
        ["git", rest @ ..] => (went_to, rest),
        _ => return None,
    };
    let names_another = |word: &&str| *word == "-C" || word.starts_with("--work-tree");
    folder
        .filter(|folder| is_whole_path(folder) && !rest.iter().any(names_another))
        .map(str::to_owned)
}

fn is_whole_path(path: &str) -> bool {
    path.starts_with('/') && !path.contains(['$', '`', '*', '?'])
}

fn on_files(program: &str, args: &[String]) -> OnFiles {
    match program {
        "rm" | "rmdir" | "unlink" | "trash" | "mv" => return OnFiles::TakesAway,
        "git" => {}
        _ => return OnFiles::Nothing,
    }
    let Some((at, sub)) = subcommand(args, GIT_WITH_A_VALUE) else {
        return OnFiles::Nothing;
    };
    let behind = args.get(at + 1..).unwrap_or_default();
    let has = |listed: &[&str]| behind.iter().any(|word| listed.contains(&&**word));
    let puts_back = match sub {
        "rm" | "mv" | "clean" => return OnFiles::TakesAway,
        "checkout" => !has(&["-b", "-B", "--orphan"]),
        "switch" => !has(&["-c", "-C", "--create", "--orphan"]),
        "restore" => !has(&["--staged", "-S"]) || has(&["--worktree", "-W"]),
        "reset" => has(&["--hard", "--merge", "--keep"]),
        "stash" => !matches!(
            behind.first().map(String::as_str),
            Some("list" | "show" | "drop" | "clear" | "create" | "store")
        ),
        "apply" => !has(&["--check", "--cached", "--stat"]),
        "merge" | "rebase" | "pull" | "revert" | "cherry-pick" | "am" => true,
        _ => false,
    };
    if puts_back {
        OnFiles::PutsBack
    } else {
        OnFiles::Nothing
    }
}
