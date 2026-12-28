//! What `git` is given in place of a filter that does not run here.
//!
//! `git` passes a file through its clean filter for two reasons: to store it, and to see whether it
//! still is what the index holds. The second it does on nearly every run, whatever that run is for:
//! each file whose times differ from those it recorded, and each one written in the second the
//! index was, is read again. A filter is not told which of the two it is, and `git` ends the run
//! over a required one that fails. So a value that always fails breaks a commit over a file nobody
//! touched, and one that passes the content on may store it.
//!
//! The value given here never passes on what the index does not already hold ([`ANSWER`]):
//!
//! - of a file `git` only looks at, it says a fixed text, which is not what the index holds. `git`
//!   then takes the file for changed, leaves its entry alone and asks again another time. Only the
//!   `git` this crate started may be told so ([`looked`]): one that a hook starts is given the same
//!   filters, and what it asks about it may store;
//! - a file that is what a checkout of the index would write passes as it is. Whatever `git` then
//!   stores, it has;
//! - at any other file it fails, and `git` stops.
//!
//! The words are POSIX `sh`, which `git` brings along on Windows.

use std::path::{Component, Path};

use crate::argv::{OWN_COMMIT, is_persons_merge, subcommand_at, subcommand_of};
use crate::named_programs::End;

/// These only compare files, so a filter that does not run passes the content on.
const COMPARING: [&str; 2] = ["diff", "status"];

/// These store no file of the working tree themselves, but overwrite some, and a merge first has
/// another `git` store the person's unsaved edits.
const OVERWRITING: [&str; 5] = ["checkout", "merge", "pull", "restore", "worktree"];

/// A filter value is one argument, and Linux allows one 128 KiB.
const VALUE_LIMIT: usize = 64 * 1024;

/// The start of every program here, the same in each and on one line with the rest. `git` repeats
/// the value of a filter that fails, and `crate::stopped_by_filter` knows such a line by this. What
/// the program itself would say is not said.
pub(crate) const STAND_IN: &str = ": stands in for a filter; exec 2>/dev/null; ";

/// Which files a run stores from the working tree.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Stores {
    /// None: it takes what the index holds.
    None,
    /// None, and it overwrites a file only when that is unedited, so the answer has to be right.
    NoneButOverwrites,
    /// The same, and a hook of the run may start a `git` that stores any.
    NoneButOverwritesAndHooks,
    /// Those below these paths, from the top of the repository.
    Below(Vec<String>),
    /// Any it passes through the filter, for all this module knows.
    Any,
}

/// What a run does with the content of files whose filter does not run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ContentUse {
    Compares,
    /// Stores or writes files.
    Changes(Stores),
}

/// The settings of a filter that make `git` stop before it stores or writes a file through it.
pub(crate) struct Guard {
    clean: String,
    pub(crate) process: String,
}

impl Guard {
    pub(crate) fn at(&self, end: End) -> &str {
        match end {
            End::Clean => &self.clean,
            // An empty one starts nothing, at which `git` stops when the filter is required.
            End::Smudge => "",
        }
    }
}

impl ContentUse {
    pub(crate) fn of<S: AsRef<str>>(cwd: &Path, args: &[S]) -> Self {
        let stores = match subcommand_of(args) {
            Some(verb) if COMPARING.contains(&verb) => return Self::Compares,
            _ if is_persons_merge(args) => Stores::NoneButOverwritesAndHooks,
            Some(verb) if OVERWRITING.contains(&verb) => Stores::NoneButOverwrites,
            _ if takes_the_index(args) => Stores::None,
            Some("add" | "commit") => below(cwd, args).map_or(Stores::Any, Stores::Below),
            _ => Stores::Any,
        };
        Self::Changes(stores)
    }

    /// Settings under which a merge would ask a clean filter for something else than a look, given
    /// beside one that stands in. With the first it stores the answer to a conflict that the person
    /// gave before, and with the second it merges what the filter makes of each stored version. The
    /// conflict is then left for the person, and the versions are merged as they are stored.
    pub(crate) fn merge_settings(&self) -> &'static [&'static str] {
        match self {
            Self::Compares => &[],
            Self::Changes(_) => &["rerere.autoUpdate=false", "merge.renormalize=false"],
        }
    }

    /// Whether what stands in asks which `git` started it ([`looked`]).
    pub(crate) fn asks_who_looks(&self) -> bool {
        matches!(
            self,
            Self::Changes(
                Stores::None | Stores::Below(_) | Stores::NoneButOverwritesAndHooks
            )
        )
    }

    /// What stands in for `filter` where neither end of it may pass content; `None` where it may.
    pub(crate) fn guard(&self, filter: &str) -> Option<Guard> {
        let Self::Changes(stores) = self else {
            return None;
        };
        Some(Guard {
            clean: clean(filter, stores),
            process: process(stores),
        })
    }
}

/// Whether the run is an `update-index` or a `commit` that reads no file of the working tree but to
/// compare it: every word is one of these.
pub(crate) fn takes_the_index<S: AsRef<str>>(args: &[S]) -> bool {
    let words = args.iter().skip(subcommand_at(args).unwrap_or(args.len()));
    let mut words = words.map(AsRef::as_ref);
    let (alone, with_a_value): (&[&str], &[&str]) = match words.next() {
        Some("commit") => (
            &[
                "-q",
                "--quiet",
                "--no-verify",
                "--no-edit",
                "--cleanup=strip",
            ],
            &["-m", "--message"],
        ),
        Some("update-index") => (&["-z", "--add", "--index-info"], &["--cacheinfo"]),
        _ => return false,
    };
    while let Some(word) = words.next() {
        if with_a_value.contains(&word) {
            words.next();
        } else if !alone.contains(&word) {
            return false;
        }
    }
    true
}

/// What follows `--`.
pub(crate) fn paths_of<S: AsRef<str>>(args: &[S]) -> Vec<&str> {
    args.iter()
        .map(AsRef::as_ref)
        .skip_while(|arg| *arg != "--")
        .skip(1)
        .collect()
}

/// The paths of the run, when each is one from the top as what `git` calls a file is, and they fit
/// into a value. One that holds a line end does not, or the value would not be one line.
fn below<S: AsRef<str>>(cwd: &Path, args: &[S]) -> Option<Vec<String>> {
    let paths = paths_of(args);
    let is_plain = |path: &&str| {
        let mut parts = Path::new(path).components();
        !path.is_empty()
            && !path.contains('\n')
            && parts.all(|part| matches!(part, Component::Normal(_)))
    };
    // The run's own `--work-tree` or `-c core.worktree` names another top.
    let before = args.iter().take(subcommand_at(args).unwrap_or(args.len()));
    let mut before = before.map(AsRef::as_ref);
    let is_top = cwd.join(".git").exists() && before.all(|word| OWN_COMMIT.contains(&word));
    let fits = paths.iter().map(|path| path.len() + 3).sum::<usize>() <= VALUE_LIMIT;
    let known = is_top && fits && !paths.is_empty() && paths.iter().all(is_plain);
    known.then(|| {
        let paths = paths.iter().map(|path| path.trim_end_matches('/'));
        paths.map(str::to_string).collect()
    })
}

/// In quotes the shell takes every other sign as it is.
fn quoted(text: &str) -> String {
    format!("'{}'", text.replace('\'', "'\\''"))
}

/// The shell function `stored`: whether the run itself would store the file `$f`, or may.
///
/// A file lies below a path when one of its folders is that file on disk (`-ef`), whatever the
/// spelling: on macOS `git` composes a name saved letter by letter, for the index and for the
/// filter, and a file system may tell no case apart. The names are compared as well, for one that
/// is gone.
fn stored(stores: &Stores) -> String {
    let paths: Vec<String> = match stores {
        Stores::Any => return "stored() { :; }; ".to_string(),
        Stores::None | Stores::NoneButOverwrites | Stores::NoneButOverwritesAndHooks => Vec::new(),
        Stores::Below(paths) => paths.iter().map(|path| quoted(path)).collect(),
    };
    format!(
        "stored() {{ d=$f; while :; do \
         for p in {}; do if [ \"$d\" = \"$p\" ] || [ \"$d\" -ef \"$p\" ]; then return 0; fi; done; \
         case $d in */*) d=${{d%/*}};; *) return 1;; esac; done; }}; ",
        paths.join(" ")
    )
}

/// The shell function `looked`: whether `git` only looks at the file. That is known of the run
/// itself and of no `git` it started.
///
/// A commit runs the person's hooks, and one may start a `git` that stores files. `git` names each
/// process after the one that started it, as `outer/inner`, for its traces
/// (`crate::environment::show_nesting`), so a name with a `/` or none at all is not the run's.
/// A hook's `git diff` is stopped as well: hooks save its answer, put the files back as they are
/// stored and apply it again, and a made-up answer would cost the person the edit.
///
/// No hook runs in the runs that overwrite files, a person's merge aside, but a pull starts a `git merge`, which compares
/// files as well. When that one stores the person's unsaved edits it does so in an index of its own.
fn looked(stores: &Stores) -> &'static str {
    match stores {
        Stores::NoneButOverwrites => "looked() { [ -z \"$GIT_INDEX_FILE\" ]; }; ",
        _ => "looked() { case $GIT_TRACE2_PARENT_SID in */*|'') return 1;; esac; ! stored; }; ",
    }
}

/// The answer for the file `$f`, by the functions each kind of filter has for it: `held` says
/// whether the file is what the index holds, `pass` gives what the index holds, and `tell` the
/// text for a file that is not compared.
const ANSWER: &str = "if held; then pass; elif looked; then tell; else exit 1; fi";

/// [`ANSWER`], without the comparison where nothing comes of it: it costs a few programs for each
/// file, and there may be thousands.
fn answer(stores: &Stores) -> String {
    match stores {
        Stores::Any | Stores::NoneButOverwrites | Stores::NoneButOverwritesAndHooks => ANSWER.to_string(),
        Stores::None | Stores::Below(_) => format!("if looked; then tell; el{ANSWER}"),
    }
}

/// What a file `git` only looks at is said to hold.
const NOT_COMPARED: &str = "not compared";

/// `filter.<name>.clean`: `git` writes the file to it, `%f` is its name from the top and `%%` a `%`.
///
/// What a checkout would write is the stored form with the line ends and the encoding the
/// attributes ask for, so both forms count. The nested `git` has the filter turned off, or it would
/// start this one again.
fn clean(filter: &str, stores: &Stores) -> String {
    let off: String = ["clean=", "smudge=", "process=", "required=false"]
        .iter()
        .map(|setting| format!("-c {} ", quoted(&format!("filter.{filter}.{setting}"))))
        .collect();
    let body = format!(
        "{}{}\
         written() {{ git {off}cat-file --filters \":0:$f\"; }}; \
         held() {{ i=$(git rev-parse -q --verify \":0:$f\") && h=$(git hash-object --stdin) && \
         {{ [ \"$h\" = \"$i\" ] || [ \"$h\" = \"$(written | git hash-object --stdin)\" ]; }}; }}; \
         pass() {{ if [ \"$h\" = \"$i\" ]; then git cat-file blob \"$i\"; else written; fi; }}; \
         tell() {{ printf '%s\\n' '{NOT_COMPARED}'; }}; {}",
        stored(stores),
        looked(stores),
        answer(stores)
    );
    format!("{STAND_IN}f=%f; {}", body.replace('%', "%%"))
}

/// `filter.<name>.process`, for a filter that has one: no value takes it back, and beside it `git`
/// starts no `clean`. It speaks the protocol of gitattributes(5), "Long Running Filter Process":
/// packets that start with their length in four hexadecimal digits, `0000` for the end of a list.
///
/// It offers `clean` alone, so `git` stops where it would write a file. What it was sent does not
/// fit into a variable, so the file on disk is compared, as it is and up to the length of one
/// packet; what passes is from the index either way.
fn process(stores: &Stores) -> String {
    format!(
        // `n` reads a length, and `u` a list up to its end, giving each packet to `k`, which keeps
        // the name of the file, or to `d`, which reads past the content. `s` sends a list of lines.
        "{STAND_IN}{}{}\
         n() {{ l=$(dd bs=1 count=4 2>/dev/null); [ ${{#l}} -eq 4 ] && l=$((0x$l-4)); }}; \
         u() {{ while n; do if [ $l -lt 0 ]; then return 0; fi; \"$1\"; done; return 1; }}; \
         k() {{ v=$(dd bs=1 count=$l 2>/dev/null); case $v in pathname=*) f=${{v#pathname=}};; esac; }}; \
         d() {{ while [ $l -gt 0 ]; do c=$(dd bs=$l count=1 2>/dev/null | wc -c); \
         [ $c -gt 0 ] || exit 1; l=$((l-$c)); done; }}; \
         s() {{ for t; do printf '%04x%s\\n' $((${{#t}}+5)) \"$t\"; done; printf 0000; }}; \
         held() {{ i=$(git rev-parse -q --verify \":0:$f\") && b=$(git cat-file -s \"$i\") && \
         [ $b -gt 0 ] && [ $b -le 65516 ] && \
         [ \"$i\" = \"$(git hash-object --no-filters -- \"$f\")\" ]; }}; \
         pass() {{ printf %04x $((b+4)); git cat-file blob \"$i\"; printf 0000; }}; \
         tell() {{ s '{NOT_COMPARED}'; }}; \
         sent() {{ s status=success; \"$1\"; printf 0000; }}; \
         u k; s git-filter-server version=2; u k; s capability=clean; \
         while u k; do u d; {}; done",
        stored(stores),
        looked(stores),
        answer(stores)
            .replace("pass;", "sent pass;")
            .replace("tell;", "sent tell;")
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::argv::{as_own_run, as_persons_merge};

    #[test]
    fn only_a_run_known_to_store_less_may_do_more_than_fail() {
        let folder = tempfile::tempdir().expect("folder");
        std::fs::create_dir(folder.path().join(".git")).expect("git folder");
        let of = |args: &[&str]| ContentUse::of(folder.path(), args);
        let below = |paths: &[&str]| {
            let paths = paths.iter().map(ToString::to_string).collect();
            ContentUse::Changes(Stores::Below(paths))
        };
        let none = ContentUse::Changes(Stores::None);
        let overwrites = ContentUse::Changes(Stores::NoneButOverwrites);
        let any = ContentUse::Changes(Stores::Any);
        let long = "x".repeat(VALUE_LIMIT);
        for (args, content) in [
            (vec!["status", "--", "a"], ContentUse::Compares),
            (vec!["pull", ".", "x"], overwrites.clone()),
            (vec!["merge", "x"], overwrites),
            (
                as_persons_merge(&["merge", "x"]),
                ContentUse::Changes(Stores::NoneButOverwritesAndHooks),
            ),
            (vec!["commit", "-m", "-a", "--quiet"], none.clone()),
            (
                vec!["commit", "--quiet", "--no-edit", "--cleanup=strip"],
                none.clone(),
            ),
            (vec!["update-index", "-z", "--index-info"], none.clone()),
            (vec!["update-index", "--cacheinfo", "1,2,--add"], none),
            (
                vec!["commit", "-m", "x", "--", "a/", "b"],
                below(&["a", "b"]),
            ),
            (as_own_run(&["commit", "-m", "x", "--", "a"]), below(&["a"])),
            (
                vec!["-c", "user.useConfigOnly=true", "commit", "--", "a"],
                below(&["a"]),
            ),
            (vec!["add", "--", "a"], below(&["a"])),
            (vec!["commit", "-am", "x"], any.clone()),
            (vec!["commit", "-m", "x", "--include"], any.clone()),
            (vec!["update-index", "--add", "a"], any.clone()),
            (vec!["add", "-A"], any.clone()),
            (vec!["add", "--", "."], any.clone()),
            (vec!["add", "--", "a", "../b"], any.clone()),
            (vec!["add", "--", "/a"], any.clone()),
            (vec!["add", "--", "a\nb"], any.clone()),
            (vec!["add", "--", &long], any.clone()),
            (vec!["--work-tree=/w", "add", "--", "a"], any.clone()),
            (
                vec!["-c", "core.worktree=/w", "add", "--", "a"],
                any.clone(),
            ),
            (vec!["a-later-verb"], any.clone()),
        ] {
            assert_eq!(of(&args), content, "{args:?}");
        }
        let inside = ContentUse::of(&folder.path().join("inside"), &["add", "--", "a"]);
        assert_eq!(inside, any);
    }
}
