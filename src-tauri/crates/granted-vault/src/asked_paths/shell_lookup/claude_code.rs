//! The commands Claude Code itself takes for reads, judged for the folders this conversation may read. A
//! rule that has it ask before every command takes that away from it, and gives it back to this.

use std::path::{Path, PathBuf};

use super::{
    GREP, Word, argument_reads, is_count_flag, may_match, ordinary_name, resolve_for_comparison,
    secret_word_in_file_name, stage_reads,
};

/// Names looked at for one search of a folder. A larger one asks.
const MOST_SEARCHED: usize = 20_000;
/// How often one command may go to another folder.
const MOST_MOVES: usize = 4;

const GIT_DIFF_FLAGS: &[&str] = &[
    "--",
    "-p",
    "--patch",
    "--no-patch",
    "-s",
    "--stat",
    "--shortstat",
    "--numstat",
    "--name-only",
    "--name-status",
    "--summary",
    "--cached",
    "--staged",
    "--no-color",
    "--color",
    "--word-diff",
    "--unified",
    "--ignore-all-space",
    "--ignore-space-change",
    "--diff-filter",
    "--find-renames",
    "-w",
    "-b",
    "-M",
];

/// Forms of Git that read, each with the only flags it takes here. `-<number>` passes for those that count.
const GIT_READS: &[(&str, &[&str])] = &[
    (
        "status",
        &[
            "--",
            "-s",
            "-b",
            "-sb",
            "-u",
            "-uno",
            "-uall",
            "--short",
            "--branch",
            "--porcelain",
            "--untracked-files",
            "--ignored",
            "--no-color",
        ],
    ),
    ("diff", GIT_DIFF_FLAGS),
    ("show", GIT_DIFF_FLAGS),
    ("log", GIT_DIFF_FLAGS),
    ("blame", &["--", "-w", "-L", "--date"]),
    (
        "ls-files",
        &[
            "--",
            "-m",
            "-o",
            "-d",
            "-c",
            "-s",
            "--modified",
            "--others",
            "--deleted",
            "--cached",
            "--stage",
            "--exclude-standard",
        ],
    ),
];

/// These name a branch or a remote to make one, so they pass with these flags alone.
const GIT_LISTS: &[(&str, &[&str])] = &[
    (
        "branch",
        &[
            "-a",
            "-r",
            "-v",
            "-vv",
            "-av",
            "--all",
            "--remotes",
            "--list",
            "--show-current",
            "--verbose",
            "--no-color",
        ],
    ),
    ("remote", &["-v", "--verbose"]),
];

/// A `cd` counts only within its own part of a pipe, so each part must hold wherever the shell may be.
pub(super) fn all_read(roots: &[PathBuf], base: &Path, stages: &[Vec<Word>]) -> bool {
    let mut bases = vec![base.to_path_buf()];
    stages.iter().all(|stage| {
        if stage.first().is_some_and(|name| is(name, "cd")) {
            let moved = moves_to(roots, &bases, stage);
            let is_near = moved.is_some() && bases.len() <= MOST_MOVES;
            bases.extend(moved.into_iter().flatten());
            return is_near;
        }
        let has_moved = bases.len() > 1;
        bases
            .iter()
            .all(|base| stage_reads(roots, base, stage) || reads(roots, base, stage, has_moved))
    })
}

fn is(word: &Word, name: &str) -> bool {
    word.text == name && !word.expands && !word.home
}

/// The folders a `cd` may lead to.
fn moves_to(roots: &[PathBuf], bases: &[PathBuf], stage: &[Word]) -> Option<Vec<PathBuf>> {
    let [_, to] = stage else {
        return None;
    };
    if to.expands || to.home || to.text.is_empty() || to.text.starts_with('-') {
        return None;
    }
    let folders: Vec<PathBuf> = bases
        .iter()
        .map(|base| base.join(&to.text))
        .filter(|folder| folder.is_dir())
        .collect();
    let stay_inside = bases
        .iter()
        .all(|base| argument_reads(roots, base, &to.text, false, false, true));
    (stay_inside && !folders.is_empty()).then_some(folders)
}

fn reads(roots: &[PathBuf], base: &Path, stage: &[Word], has_moved: bool) -> bool {
    let Some((name, arguments)) = stage.split_first() else {
        return false;
    };
    if name.expands || name.home {
        return false;
    }
    match name.text.as_str() {
        "echo" => arguments.iter().all(|word| !word.expands && !word.home),
        "which" => arguments.iter().all(|word| {
            is(word, "-a") || !word.expands && !word.home && !word.text.starts_with(['-', '/'])
        }),
        "diff" => prints(roots, base, arguments, |flag| {
            matches!(
                flag,
                "-u" | "-q" | "-w" | "-b" | "-y" | "--brief" | "--unified"
            )
        }),
        "sed" => shows_lines(roots, base, arguments),
        "grep" | "egrep" | "fgrep" => searches(roots, base, arguments),
        // In another folder Git reads the settings of whatever repository is there.
        "git" => !has_moved && is_the_folder_s_own_git(roots, base) && git(roots, base, arguments),
        _ => false,
    }
}

/// Files alone, none of them private.
fn prints(
    roots: &[PathBuf],
    base: &Path,
    arguments: &[Word],
    takes: impl Fn(&str) -> bool,
) -> bool {
    arguments.iter().all(|word| {
        if word.text.starts_with('-') {
            return takes(&word.text);
        }
        !word.expands && argument_reads(roots, base, &word.text, false, word.home, false)
    })
}

/// `sed -n '3,40p' file`: nothing but lines by their numbers.
fn shows_lines(roots: &[PathBuf], base: &Path, arguments: &[Word]) -> bool {
    let [quiet, lines, files @ ..] = arguments else {
        return false;
    };
    let is_number = |text: &str| !text.is_empty() && text.bytes().all(|one| one.is_ascii_digit());
    let names_lines = lines.text.split(';').all(|one| {
        let one = one.trim().strip_suffix('p').unwrap_or_default();
        let (from, to) = one.split_once(',').unwrap_or((one, "1"));
        is_number(from) && (is_number(to) || to == "$")
    });
    is(quiet, "-n") && names_lines && prints(roots, base, files, |_| false)
}

/// What a `grep` was given.
#[derive(Default)]
struct Search<'a> {
    is_recursive: bool,
    has_pattern: bool,
    /// Names of files that are searched. None: every file.
    only: Vec<&'a str>,
    passed_over: Vec<&'a str>,
    places: Vec<&'a Word>,
}

impl<'a> Search<'a> {
    fn of(arguments: &'a [Word]) -> Option<Self> {
        let mut search = Self::default();
        let mut words = arguments.iter();
        while let Some(word) = words.next() {
            let text = word.text.as_str();
            if text == "--" {
                return None;
            }
            if let Some(long) = text.strip_prefix("--") {
                search.take_long(text, long)?;
            } else if let Some(letters) = text.strip_prefix('-').filter(|rest| !rest.is_empty()) {
                if search.take_letters(letters)? {
                    let value = words.next()?;
                    if value.expands || value.home {
                        return None;
                    }
                }
            } else if search.has_pattern {
                search.places.push(word);
            } else {
                // A pattern that the shell makes names of files of is no pattern.
                if word.expands || word.home {
                    return None;
                }
                search.has_pattern = true;
            }
        }
        search.has_pattern.then_some(search)
    }

    fn take_long(&mut self, whole: &'a str, long: &'a str) -> Option<()> {
        let (name, value) = long.split_once('=').unwrap_or((long, ""));
        let is_plain = !value.contains(['/', '{', '[', '!', '^', '\\', ',']);
        match name {
            "recursive" if value.is_empty() => self.is_recursive = true,
            "include" if !value.is_empty() && is_plain => self.only.push(value),
            "exclude-dir" if !value.is_empty() && is_plain => {
                if !value.contains(['*', '?']) {
                    self.passed_over.push(value);
                }
            }
            "exclude" if !value.is_empty() => {}
            "regexp" if !value.is_empty() => self.has_pattern = true,
            _ => {
                let flag = whole.split('=').next().unwrap_or_default();
                return GREP.long.contains(&flag).then_some(());
            }
        }
        Some(())
    }

    /// Whether the next word is the value of the last letter.
    fn take_letters(&mut self, letters: &str) -> Option<bool> {
        if letters.bytes().all(|one| one.is_ascii_digit()) {
            return Some(false);
        }
        for (at, letter) in letters.char_indices() {
            if letter == 'r' {
                self.is_recursive = true;
                continue;
            }
            if !GREP.short.contains(letter) && letter != 'P' {
                return None;
            }
            self.has_pattern |= letter == 'e';
            if GREP.valued.contains(letter) {
                return Some(at + letter.len_utf8() == letters.len());
            }
        }
        Some(false)
    }

    fn may_open(&self, name: &str) -> bool {
        self.only.is_empty() || self.only.iter().any(|one| may_match(one, name))
    }
}

fn searches(roots: &[PathBuf], base: &Path, arguments: &[Word]) -> bool {
    let Some(search) = Search::of(arguments) else {
        return false;
    };
    let in_folder = |folder: &Path| search.is_recursive && opens_nothing_private(folder, &search);
    if search.places.is_empty() {
        // Of a pipe it reads what comes before it.
        return !search.is_recursive || in_folder(base);
    }
    let mut places = search.places.iter();
    places.all(|word| {
        if argument_reads(roots, base, &word.text, word.expands, word.home, false) {
            return true;
        }
        !word.expands
            && !word.home
            && argument_reads(roots, base, &word.text, false, false, true)
            && in_folder(&base.join(&word.text))
    })
}

/// Whether a search through `folder` opens no file that may hold a secret. It follows no link.
fn opens_nothing_private(folder: &Path, search: &Search<'_>) -> bool {
    let mut seen = 0;
    // Whether every name down to the folder is an ordinary one.
    let mut folders = vec![(folder.to_path_buf(), true)];
    while let Some((folder, is_ordinary)) = folders.pop() {
        let Ok(entries) = std::fs::read_dir(&folder) else {
            return false;
        };
        for entry in entries {
            seen += 1;
            let Ok(entry) = entry else { return false };
            let Ok(kind) = entry.file_type() else {
                return false;
            };
            if seen > MOST_SEARCHED {
                return false;
            }
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if kind.is_symlink() {
                continue;
            }
            if kind.is_dir() {
                if !search.passed_over.contains(&&*name) {
                    folders.push((entry.path(), is_ordinary && ordinary_name(&name)));
                }
                continue;
            }
            let is_open = is_ordinary && ordinary_name(&name) && !secret_word_in_file_name(&name);
            if search.may_open(&name) && !is_open {
                return false;
            }
        }
    }
    true
}

/// Whether the repository Git finds from `base` is that of the folder the agent was given, and not one that
/// lies in it, whose settings may name any program.
fn is_the_folder_s_own_git(roots: &[PathBuf], base: &Path) -> bool {
    let Some(base) = resolve_for_comparison(base) else {
        return false;
    };
    let Some(root) = roots.iter().find(|root| base.starts_with(root)) else {
        return false;
    };
    let below = base.ancestors().take_while(|folder| folder != root);
    let mut below = below.map(|folder| [".git", "HEAD"].map(|name| folder.join(name)));
    below.all(|names| names.iter().all(|name| !name.exists()))
}

fn git(roots: &[PathBuf], base: &Path, arguments: &[Word]) -> bool {
    let start = usize::from(arguments.first().is_some_and(|one| is(one, "--no-pager")));
    let Some((form, rest)) = arguments.get(start..).and_then(<[Word]>::split_first) else {
        return false;
    };
    if let Some((_, flags)) = GIT_LISTS.iter().find(|(name, _)| is(form, name)) {
        return rest.iter().all(|word| flags.contains(&word.text.as_str()));
    }
    let Some((name, flags)) = GIT_READS.iter().find(|(name, _)| is(form, name)) else {
        return false;
    };
    let also: &[&str] = if *name == "log" || *name == "show" {
        super::GIT_LOG_FLAGS
    } else {
        &[]
    };
    rest.iter().all(|word| {
        if word.text.contains("%G") {
            return false;
        }
        if !word.text.starts_with('-') {
            // `HEAD:folder/file` prints that file.
            let path = word.text.rsplit(':').next().unwrap_or_default();
            return !word.expands
                && argument_reads(roots, base, &word.text, false, word.home, true)
                && argument_reads(roots, base, path, false, false, true)
                && !path
                    .rsplit('/')
                    .next()
                    .is_some_and(secret_word_in_file_name);
        }
        let flag = word.text.split('=').next().unwrap_or_default();
        let is_context = flag
            .strip_prefix("-U")
            .is_some_and(|lines| lines.bytes().all(|one| one.is_ascii_digit()));
        flags.contains(&flag) || also.contains(&flag) || is_context || is_count_flag(flag)
    })
}
