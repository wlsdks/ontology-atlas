//! Whether a Bash command only waits or checks status, decided in memory from its text while the
//! reader hashes it. Only the answer reaches the turn's count; the text and the answer per call
//! are never kept.
//!
//! A command waits when every part of it is a wait (`sleep`, `wait`), a status check (`gh run
//! view|list|watch`, `gh pr checks|view|status`, not reading a log or comments) or output
//! shaping (`grep`, `jq`, `tail`, ...), at least one part is a wait or a status check, and
//! nothing is written to a file. The condition of an `until`, `while` or `if` may also probe
//! (`curl`, `pgrep`, `kill -0`, ...). `bash -c` is read inside. Anything else, such as a build or
//! a test run after a `sleep`, does not wait.

/// Parts that wait for time or a background job.
const WAITS: [&str; 2] = ["sleep", "wait"];
/// `gh` subcommands that read a run's or a pull request's state.
const GH_STATUS: [[&str; 2]; 6] = [
    ["run", "view"],
    ["run", "list"],
    ["run", "watch"],
    ["pr", "checks"],
    ["pr", "view"],
    ["pr", "status"],
];
/// `gh` flags that read a run's log or a pull request's discussion to act on it, not to wait.
const GH_READS: [&str; 6] = ["--log", "--log-failed", "--comments", "-c", "--web", "-w"];
/// Parts that only shape or print what a check showed, or move around; they never wait alone.
const SHAPING: [&str; 25] = [
    "echo", "printf", "grep", "egrep", "fgrep", "jq", "head", "tail", "wc", "cut", "sort", "uniq",
    "tr", "date", "cat", "true", "false", "test", "[", "[[", "break", "continue", "exit", "cd",
    "seq",
];
/// Parts a loop's or an `if`'s condition may run to ask whether something is ready.
const PROBES: [&str; 8] = ["curl", "nc", "pgrep", "ps", "lsof", "kill", "stat", "ls"];
/// Shells whose `-c` script is read as a command of its own.
const SHELLS: [&str; 3] = ["bash", "sh", "zsh"];
/// How deep `bash -c` scripts are read inside one another.
const MAX_DEPTH: u8 = 2;
/// How deep substitutions inside double quotes are read; deeper reads as work.
const MAX_NEST: u8 = 4;

/// True when `command` only waits or checks status.
pub(super) fn waits(command: &str) -> bool {
    waits_at(command, 0)
}

fn waits_at(command: &str, depth: u8) -> bool {
    let mut core = false;
    let mut condition = false;
    for segment in split(command, 0) {
        if segment.writes {
            return false;
        }
        let mut words = segment.words.iter().map(String::as_str).peekable();
        while let Some(&word) = words.peek() {
            match word {
                "until" | "while" | "if" | "elif" => condition = true,
                "do" | "then" | "else" => condition = false,
                "!" | "{" | "}" => {}
                _ => break,
            }
            words.next();
        }
        let rest: Vec<&str> = words.collect();
        match part(&rest, condition, depth) {
            Part::Core => core = true,
            Part::Neutral => {}
            Part::Work => return false,
        }
    }
    core
}

enum Part {
    /// A wait or a status check.
    Core,
    /// Shaping, a probe in a condition, a loop's own words, or nothing.
    Neutral,
    /// Anything that may do work.
    Work,
}

fn part(words: &[&str], condition: bool, depth: u8) -> Part {
    let words = without_prefixes(words);
    let Some(first) = words.first() else {
        return Part::Neutral;
    };
    let program = first.rsplit('/').next().unwrap_or(first);
    if matches!(program, "done" | "fi" | "for" | "in") {
        return Part::Neutral;
    }
    if WAITS.contains(&program) {
        return Part::Core;
    }
    if program == "gh" {
        let pair = [words.get(1).copied(), words.get(2).copied()];
        let status = GH_STATUS
            .iter()
            .any(|[group, verb]| pair == [Some(*group), Some(*verb)])
            && !words.iter().any(|word| GH_READS.contains(word));
        return if status { Part::Core } else { Part::Work };
    }
    if SHELLS.contains(&program) {
        return shell_script(words, depth);
    }
    if writes_by_option(program, words) {
        return Part::Work;
    }
    if SHAPING.contains(&program) || (condition && PROBES.contains(&program)) {
        return Part::Neutral;
    }
    Part::Work
}

/// A shaping part or probe told to write a file or send something: `sort -o`, `curl -o`, `-X`,
/// `-d` or `-T`, and their long forms.
fn writes_by_option(program: &str, words: &[&str]) -> bool {
    let (short, long): (&str, &[&str]) = match program {
        "sort" | "uniq" => ("o", &["--output"]),
        "curl" => (
            "oOXdT",
            &[
                "--output",
                "--remote-name",
                "--request",
                "--data",
                "--upload-file",
            ],
        ),
        _ => return false,
    };
    words
        .iter()
        .skip(1)
        .any(|word| match word.strip_prefix("--") {
            Some(_) => long.iter().any(|option| word.starts_with(option)),
            None => word
                .strip_prefix('-')
                .is_some_and(|flags| flags.chars().any(|flag| short.contains(flag))),
        })
}

/// `bash -c 'script'`: the script, read as a command one level deeper.
fn shell_script(words: &[&str], depth: u8) -> Part {
    let flag = words
        .iter()
        .position(|word| word.starts_with('-') && !word.starts_with("--") && word.contains('c'));
    let script = flag.and_then(|at| words.get(at + 1));
    match script {
        Some(script) if depth < MAX_DEPTH && waits_at(script, depth + 1) => Part::Core,
        _ => Part::Work,
    }
}

/// The words after leading `NAME=value` assignments, `env` and `timeout` with its options and
/// duration.
fn without_prefixes<'w>(mut words: &'w [&'w str]) -> &'w [&'w str] {
    loop {
        let skip = match words.first() {
            Some(word) if is_assignment(word) || *word == "env" => 1,
            Some(&"timeout") => {
                let mut at = 1;
                while let Some(option) = words.get(at).filter(|word| word.starts_with('-')) {
                    let takes_value = matches!(*option, "-s" | "-k" | "--signal" | "--kill-after");
                    at += if takes_value { 2 } else { 1 };
                }
                at + 1
            }
            _ => return words,
        };
        words = words.get(skip..).unwrap_or_default();
    }
}

fn is_assignment(word: &str) -> bool {
    word.split_once('=').is_some_and(|(name, _)| {
        !name.is_empty()
            && !name.starts_with(|c: char| c.is_ascii_digit())
            && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    })
}

/// One simple command between shell operators.
#[derive(Default)]
struct Segment {
    words: Vec<String>,
    /// An output redirect to anything but `/dev/null` or another descriptor.
    writes: bool,
}

/// Splits a command at `;`, `&`, `|`, newlines, parentheses and backticks outside quotes, quotes
/// removed; a `$(...)` or backtick substitution inside double quotes is split as commands of its
/// own. Close enough to a shell for counting; nothing it returns is kept.
fn split(command: &str, nest: u8) -> Vec<Segment> {
    let mut segments = Vec::new();
    let mut substitutions = Vec::new();
    let mut segment = Segment::default();
    let mut word = String::new();
    let mut in_word = false;
    let mut chars = command.chars().peekable();
    let end_word = |segment: &mut Segment, word: &mut String, in_word: &mut bool| {
        if *in_word {
            segment.words.push(std::mem::take(word));
            *in_word = false;
        }
    };
    while let Some(c) = chars.next() {
        match c {
            '\'' => {
                in_word = true;
                for inner in chars.by_ref() {
                    if inner == '\'' {
                        break;
                    }
                    word.push(inner);
                }
            }
            '"' => {
                in_word = true;
                while let Some(inner) = chars.next() {
                    match inner {
                        '"' => break,
                        '\\' => word.extend(chars.next()),
                        '$' if chars.next_if_eq(&'(').is_some() => {
                            substitutions.push(substitution(&mut chars, ')'));
                        }
                        '`' => substitutions.push(substitution(&mut chars, '`')),
                        _ => word.push(inner),
                    }
                }
            }
            '#' if !in_word => {
                for inner in chars.by_ref() {
                    if inner == '\n' {
                        break;
                    }
                }
                end_word(&mut segment, &mut word, &mut in_word);
                segments.push(std::mem::take(&mut segment));
            }
            '>' => {
                end_word(&mut segment, &mut word, &mut in_word);
                segment.writes |= !harmless_redirect(&mut chars);
            }
            ';' | '&' | '|' | '\n' | '(' | ')' | '`' => {
                if c == '(' && word == "$" {
                    word.clear();
                    in_word = false;
                }
                end_word(&mut segment, &mut word, &mut in_word);
                segments.push(std::mem::take(&mut segment));
            }
            _ if c.is_whitespace() => end_word(&mut segment, &mut word, &mut in_word),
            _ => {
                in_word = true;
                word.push(c);
            }
        }
    }
    end_word(&mut segment, &mut word, &mut in_word);
    segments.push(segment);
    for inner in substitutions {
        if nest < MAX_NEST {
            segments.extend(split(&inner, nest + 1));
        } else {
            // An unknown program, so the command reads as work.
            segments.push(Segment {
                words: vec!["$(".to_owned()],
                writes: false,
            });
        }
    }
    segments.retain(|segment| !segment.words.is_empty() || segment.writes);
    segments
}

/// A substitution's text up to its `end`: a `)` that closes it, or the next backtick.
fn substitution(chars: &mut std::iter::Peekable<std::str::Chars<'_>>, end: char) -> String {
    let mut inner = String::new();
    let mut open = 0_u32;
    for c in chars.by_ref() {
        if c == end && open == 0 {
            break;
        }
        if end == ')' && c == '(' {
            open += 1;
        } else if end == ')' && c == ')' {
            open -= 1;
        }
        inner.push(c);
    }
    inner
}

/// Reads a redirect's target after its `>`; true for `/dev/null` and descriptor copies (`>&2`,
/// `>&-`). `>>`, and `>&` naming a file, read as a write.
fn harmless_redirect(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) -> bool {
    let copy = chars.next_if_eq(&'&').is_some();
    while chars.peek().is_some_and(|c| *c == ' ' || *c == '\t') {
        chars.next();
    }
    let mut target = String::new();
    while let Some(&c) = chars.peek() {
        if c.is_whitespace() || matches!(c, ';' | '&' | '|' | '(' | ')' | '<' | '>' | '`') {
            break;
        }
        target.push(c);
        chars.next();
    }
    if copy {
        return target == "-" || (!target.is_empty() && target.bytes().all(|b| b.is_ascii_digit()));
    }
    matches!(target.as_str(), "/dev/null" | "/dev/stdout" | "/dev/stderr")
}
