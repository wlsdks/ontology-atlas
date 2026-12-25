//! The one file Harness › Checks reads in a repository's Git folder: `atlas-push-times.tsv`, which
//! the repository's own `pre-push` appends to. The common Git folder is found as Improve finds it
//! (`harness_improve::runtime::roots::common_dir`), the file is opened by its fixed name, regular,
//! without following a link, and only its last 256 KiB are read. Nothing else in a Git folder is
//! opened or listed, nothing is written and nothing is run. Format 1 is parsed by the page
//! (`src/widgets/harness-setup/model/checks-path/push-times.ts`).

use super::open::{OpenFailure, read_tail_below};
use crate::harness_improve::contract::{ConfigFs, Reason};
use crate::harness_improve::runtime::roots::common_dir;
use serde::Serialize;
use std::path::Path;

pub(super) const PUSH_TIMES_FILE: &str = "atlas-push-times.tsv";
/// The hook keeps the file at about 1,000 lines of well under 256 bytes each.
pub(super) const PUSH_TIMES_MAX_BYTES: u64 = 256 * 1024;

/// Where the read ended. `no-git-folder`: the bound folder has no `.git` of its own (a subfolder of
/// a repository, or no repository), so Atlas looks for no record and reads nothing above the folder.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PushTimesStatus {
    Read,
    Missing,
    /// Not UTF-8 before its last character.
    Invalid,
    Unreadable,
    NoGitFolder,
}

/// What the page gets: the record's text, or why there is none. `missing` with no path means the
/// bound folder's `.git` leads to no Git folder Atlas can use.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PushTimes {
    status: PushTimesStatus,
    /// The record's path in the common Git folder, shown with Copy file path.
    path: Option<String>,
    failure: Option<OpenFailure>,
    /// Whole lines only: a read that began past the file's start dropped its first, cut line.
    text: Option<String>,
}

pub(super) fn read_push_times(fs: &dyn ConfigFs, repository: &Path) -> PushTimes {
    // Only the bound folder's own `.git` is looked at: never a parent's, so a subfolder binding
    // reads nothing above itself and says so rather than "no record yet".
    if matches!(fs.metadata(&repository.join(".git")), Err(Reason::NotFound)) {
        return PushTimes {
            status: PushTimesStatus::NoGitFolder,
            path: None,
            failure: None,
            text: None,
        };
    }
    let Some((common, _linked)) = common_dir(fs, repository) else {
        return PushTimes {
            status: PushTimesStatus::Missing,
            path: None,
            failure: None,
            text: None,
        };
    };
    let path = Some(common.join(PUSH_TIMES_FILE).to_string_lossy().into_owned());
    match read_tail_below(&common, &[PUSH_TIMES_FILE], PUSH_TIMES_MAX_BYTES).map(whole_characters) {
        Ok(bytes) => match String::from_utf8(bytes) {
            Ok(text) => PushTimes {
                status: PushTimesStatus::Read,
                path,
                failure: None,
                text: Some(text),
            },
            Err(_) => PushTimes {
                status: PushTimesStatus::Invalid,
                path,
                failure: None,
                text: None,
            },
        },
        Err(OpenFailure::Missing) => PushTimes {
            status: PushTimesStatus::Missing,
            path,
            failure: None,
            text: None,
        },
        Err(failure) => PushTimes {
            status: PushTimesStatus::Unreadable,
            path,
            failure: Some(failure),
            text: None,
        },
    }
}

/// The bytes up to a character cut at the very end. An append caught half-written can stop inside
/// a character; that torn last line is the page's to skip, so it must not make the whole record
/// invalid. Bytes that are not UTF-8 before the end stay as they are, and read as invalid.
fn whole_characters(mut bytes: Vec<u8>) -> Vec<u8> {
    if let Err(error) = std::str::from_utf8(&bytes)
        && error.error_len().is_none()
    {
        bytes.truncate(error.valid_up_to());
    }
    bytes
}

#[cfg(test)]
mod tests {
    use super::super::open::OPENED;
    use super::*;
    use crate::harness_improve::contract::{FsCall, FsOp, RecordingConfigFs, SystemConfigFs};
    use crate::test_folder::TestFolder;
    use std::fs;
    use std::path::PathBuf;

    const SECRET: &str = "planted-7f3a";
    const RECORD: &str = "lane\tunit\tpass\t12\npush\t1765800000\tpass\t14\tmain\t90\n";

    /// A main checkout whose `.git` folder holds the record beside files that must never be read.
    fn checkout(base: &Path) -> PathBuf {
        let root = base.join("repo");
        let git = root.join(".git");
        fs::create_dir_all(git.join("worktrees")).unwrap();
        fs::write(git.join("config"), format!("[remote]\n\turl = {SECRET}\n")).unwrap();
        fs::write(git.join("HEAD"), format!("ref: refs/heads/{SECRET}\n")).unwrap();
        fs::write(
            git.join("atlas-prepush-unit-passes.json"),
            format!("{{\"{SECRET}\":1}}"),
        )
        .unwrap();
        fs::write(git.join(PUSH_TIMES_FILE), RECORD).unwrap();
        root
    }

    /// `name` as a linked worktree of `root`, its records written as Git writes them.
    fn linked(base: &Path, root: &Path, name: &str) -> PathBuf {
        let worktree = base.join(name);
        fs::create_dir_all(&worktree).unwrap();
        let admin = root.join(".git/worktrees").join(name);
        fs::create_dir_all(&admin).unwrap();
        fs::write(admin.join("commondir"), "../..\n").unwrap();
        fs::write(
            admin.join("gitdir"),
            format!("{}\n", worktree.join(".git").display()),
        )
        .unwrap();
        fs::write(admin.join("HEAD"), format!("ref: refs/heads/{SECRET}\n")).unwrap();
        fs::write(
            worktree.join(".git"),
            format!("gitdir: {}\n", admin.display()),
        )
        .unwrap();
        worktree
    }

    fn opened_by_the_reader() -> Vec<PathBuf> {
        OPENED.with(|opened| opened.borrow_mut().drain(..).collect())
    }

    fn text(read: &PushTimes) -> &str {
        read.text.as_deref().expect("the record's text")
    }

    /// Text after `fn <name>(` up to its closing brace.
    fn function_body<'a>(source: &'a str, name: &str) -> &'a str {
        let start = source
            .find(&format!("fn {name}("))
            .unwrap_or_else(|| panic!("fn {name} is in the source"));
        let open = start + source[start..].find('{').expect("a body");
        let mut depth = 0;
        for (offset, character) in source[open..].char_indices() {
            match character {
                '{' => depth += 1,
                '}' => {
                    depth -= 1;
                    if depth == 0 {
                        return &source[open..=open + offset];
                    }
                }
                _ => {}
            }
        }
        panic!("fn {name} closes");
    }

    /// Every disk touch of this read goes through `ConfigFs` or `read_tail_below`, where the gate
    /// can see it: a direct `std::fs` read or listing would bypass the recording below.
    fn assert_no_direct_disk_access() {
        const FORBIDDEN: [&str; 8] = [
            "std::fs",
            "fs::",
            "File::",
            "OpenOptions",
            "read_dir",
            "Command",
            "process::",
            "libc::",
        ];
        let own = include_str!("push_times.rs");
        let own = &own[..own.find("#[cfg(test)]").expect("a test module")];
        let roots = include_str!("../harness_improve/runtime/roots.rs");
        let mut sources = vec![("push_times.rs".to_string(), own)];
        for name in [
            "common_dir",
            "record",
            "gitdir_line",
            "is_checkout_git",
            "listed_worktree",
        ] {
            sources.push((format!("roots.rs fn {name}"), function_body(roots, name)));
        }
        for (place, source) in sources {
            for word in FORBIDDEN {
                assert!(
                    !source.contains(word),
                    "{place} names `{word}`: route it through ConfigFs or read_tail_below"
                );
            }
        }
    }

    #[test]
    fn only_the_push_times_file_is_read_in_the_git_folder() {
        assert_no_direct_disk_access();
        let base = TestFolder::canonical("push-times-only");
        let root = checkout(&base);
        let worktree = linked(&base, &root, "wt");
        let git = root.join(".git");
        let admin = git.join("worktrees/wt");
        // Inside the Git folder: the folder's own kind and real path; from a linked worktree, the
        // admin folder's real path, its two records and the common folder they name. Nothing else
        // is opened, resolved or listed there, and the record itself is opened by the reader.
        let expected = |call: &[(FsOp, PathBuf)]| -> Vec<FsCall> {
            call.iter()
                .map(|(op, path)| FsCall {
                    op: *op,
                    path: path.clone(),
                })
                .collect()
        };
        for (from, in_git) in [
            (
                root,
                // Whether the bound folder has a `.git` at all, then the resolver's own look.
                expected(&[
                    (FsOp::Metadata, git.clone()),
                    (FsOp::Metadata, git.clone()),
                    (FsOp::Canonicalize, git.clone()),
                ]),
            ),
            (
                worktree,
                expected(&[
                    (FsOp::Canonicalize, admin.clone()),
                    (FsOp::OpenRead, admin.join("commondir")),
                    (FsOp::Canonicalize, admin.join("../..")),
                    (FsOp::OpenRead, admin.join("gitdir")),
                    // The worktree's `gitdir:` line, then the admin folder, compared.
                    (FsOp::Canonicalize, admin.clone()),
                    (FsOp::Canonicalize, admin.clone()),
                ]),
            ),
        ] {
            opened_by_the_reader();
            let fs = RecordingConfigFs::new();
            let read = read_push_times(&fs, &from);
            assert_eq!(read.status, PushTimesStatus::Read);
            assert_eq!(text(&read), RECORD);
            assert_eq!(
                read.path.as_deref(),
                Some(git.join(PUSH_TIMES_FILE).to_string_lossy().as_ref())
            );
            let returned = serde_json::to_string(&read).unwrap();
            assert!(
                !returned.contains(SECRET),
                "no other file's text is returned"
            );

            let calls = fs.calls();
            assert!(
                calls.iter().all(|call| call.op != FsOp::ReadDir),
                "no folder is listed: {calls:?}"
            );
            let reached: Vec<FsCall> = calls
                .into_iter()
                .filter(|call| call.path.starts_with(&git))
                .collect();
            assert_eq!(reached, in_git, "what reaches into the Git folder");
            assert_eq!(opened_by_the_reader(), vec![git.join(PUSH_TIMES_FILE)]);
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_link_at_the_name_is_refused() {
        let base = TestFolder::canonical("push-times-link");
        let root = checkout(&base);
        let git = root.join(".git");
        fs::remove_file(git.join(PUSH_TIMES_FILE)).unwrap();
        std::os::unix::fs::symlink(git.join("config"), git.join(PUSH_TIMES_FILE)).unwrap();
        let read = read_push_times(&SystemConfigFs, &root);
        assert_eq!(read.status, PushTimesStatus::Unreadable);
        assert_eq!(read.failure, Some(OpenFailure::Link));
        assert_eq!(read.text, None);
    }

    #[cfg(unix)]
    #[test]
    fn a_hard_link_at_the_name_is_refused() {
        let base = TestFolder::canonical("push-times-hard-link");
        let root = checkout(&base);
        let git = root.join(".git");
        fs::remove_file(git.join(PUSH_TIMES_FILE)).unwrap();
        fs::hard_link(git.join("config"), git.join(PUSH_TIMES_FILE)).unwrap();
        let read = read_push_times(&SystemConfigFs, &root);
        assert_eq!(read.status, PushTimesStatus::Unreadable);
        assert_eq!(read.failure, Some(OpenFailure::Link));
        assert_eq!(read.text, None);
        assert!(!serde_json::to_string(&read).unwrap().contains(SECRET));
    }

    #[test]
    fn a_folder_at_the_name_is_refused() {
        let base = TestFolder::canonical("push-times-folder");
        let root = checkout(&base);
        let git = root.join(".git");
        fs::remove_file(git.join(PUSH_TIMES_FILE)).unwrap();
        fs::create_dir(git.join(PUSH_TIMES_FILE)).unwrap();
        let read = read_push_times(&SystemConfigFs, &root);
        assert_eq!(read.status, PushTimesStatus::Unreadable);
        // Unix opens the folder and the handle is not a file; Windows refuses to open
        // a folder as a file at all. Either way nothing is read.
        #[cfg(unix)]
        assert_eq!(read.failure, Some(OpenFailure::NotAFile));
        #[cfg(windows)]
        assert_eq!(read.failure, Some(OpenFailure::PermissionDenied));
        assert_eq!(read.text, None);
    }

    #[test]
    fn a_commondir_that_does_not_name_the_root_back_reads_nothing() {
        let base = TestFolder::canonical("push-times-planted");
        let root = checkout(&base);
        let worktree = linked(&base, &root, "wt");
        // The record names another folder, so this one is not a listed worktree of `root`.
        let other = base.join("other");
        fs::create_dir_all(&other).unwrap();
        fs::write(
            root.join(".git/worktrees/wt/gitdir"),
            format!("{}\n", other.join(".git").display()),
        )
        .unwrap();
        opened_by_the_reader();
        let read = read_push_times(&SystemConfigFs, &worktree);
        assert_eq!(read.status, PushTimesStatus::Missing);
        assert_eq!(read.path, None);
        assert_eq!(opened_by_the_reader(), Vec::<PathBuf>::new());
    }

    #[test]
    fn a_submodule_reads_the_record_in_the_folder_its_gitdir_names() {
        let base = TestFolder::canonical("push-times-submodule");
        let modules = base.join("super/.git/modules/sub");
        fs::create_dir_all(&modules).unwrap();
        fs::write(modules.join("config"), SECRET).unwrap();
        fs::write(modules.join(PUSH_TIMES_FILE), RECORD).unwrap();
        let sub = base.join("super/sub");
        fs::create_dir_all(&sub).unwrap();
        // Git writes a submodule's `.git` file relative, and its admin folder has no `commondir`.
        fs::write(sub.join(".git"), "gitdir: ../.git/modules/sub\n").unwrap();
        opened_by_the_reader();
        let read = read_push_times(&SystemConfigFs, &sub);
        assert_eq!(read.status, PushTimesStatus::Read);
        assert_eq!(text(&read), RECORD);
        assert_eq!(
            read.path.as_deref(),
            Some(modules.join(PUSH_TIMES_FILE).to_string_lossy().as_ref())
        );
        assert_eq!(opened_by_the_reader(), vec![modules.join(PUSH_TIMES_FILE)]);
    }

    #[test]
    fn a_gitdir_naming_another_checkouts_git_folder_reads_nothing() {
        let base = TestFolder::canonical("push-times-borrowed");
        let other = checkout(&base);
        let root = base.join("borrower");
        fs::create_dir_all(&root).unwrap();
        fs::write(
            root.join(".git"),
            format!("gitdir: {}\n", other.join(".git").display()),
        )
        .unwrap();
        opened_by_the_reader();
        let read = read_push_times(&SystemConfigFs, &root);
        assert_eq!((read.status, read.path), (PushTimesStatus::Missing, None));
        assert_eq!(opened_by_the_reader(), Vec::<PathBuf>::new());
    }

    #[test]
    fn no_record_is_missing_with_its_place_known() {
        let base = TestFolder::canonical("push-times-missing");
        let root = checkout(&base);
        fs::remove_file(root.join(".git").join(PUSH_TIMES_FILE)).unwrap();
        let read = read_push_times(&SystemConfigFs, &root);
        assert_eq!(read.status, PushTimesStatus::Missing);
        assert!(read.path.is_some(), "the record's place is known");
    }

    #[test]
    fn a_subfolder_binding_has_no_git_folder_and_reads_nothing_above_itself() {
        let base = TestFolder::canonical("push-times-subfolder");
        let root = checkout(&base);
        let sub = root.join("packages/app");
        fs::create_dir_all(&sub).unwrap();
        opened_by_the_reader();
        let recording = RecordingConfigFs::new();
        let read = read_push_times(&recording, &sub);
        assert_eq!(read.status, PushTimesStatus::NoGitFolder);
        assert_eq!((read.path, read.text), (None, None));
        assert_eq!(
            recording.calls(),
            vec![FsCall {
                op: FsOp::Metadata,
                path: sub.join(".git"),
            }],
            "one look at the bound folder's own .git, nothing above it"
        );
        assert_eq!(opened_by_the_reader(), Vec::<PathBuf>::new());
        assert_eq!(
            serde_json::to_value(PushTimesStatus::NoGitFolder).unwrap(),
            "no-git-folder"
        );
    }

    #[test]
    fn a_large_record_returns_only_its_last_whole_lines() {
        let base = TestFolder::canonical("push-times-tail");
        let root = checkout(&base);
        let line = format!("lane\tunit\tpass\t{}\n", "1".repeat(40));
        let lines = (usize::try_from(PUSH_TIMES_MAX_BYTES).unwrap() / line.len()) + 50;
        let whole = format!("FIRST{}", line.repeat(lines));
        fs::write(root.join(".git").join(PUSH_TIMES_FILE), &whole).unwrap();
        let read = read_push_times(&SystemConfigFs, &root);
        let tail = text(&read);
        assert!(tail.len() as u64 <= PUSH_TIMES_MAX_BYTES);
        assert!(!tail.contains("FIRST"));
        assert!(whole.ends_with(tail));
        assert!(tail.starts_with("lane\t"), "a line cut mid-way is dropped");
        assert_eq!(tail.len() % line.len(), 0);

        // A cut that falls exactly at a line's start keeps that line: 4,096 lines of 64 bytes.
        let line = format!("lane\tunit\tpass\t{}\n", "1".repeat(48));
        let exact = line.repeat(usize::try_from(PUSH_TIMES_MAX_BYTES).unwrap() / line.len());
        assert_eq!(exact.len() as u64, PUSH_TIMES_MAX_BYTES);
        fs::write(
            root.join(".git").join(PUSH_TIMES_FILE),
            format!("{}\n{exact}", "x".repeat(9)),
        )
        .unwrap();
        let read = read_push_times(&SystemConfigFs, &root);
        assert_eq!(text(&read), exact.as_str());
    }

    #[test]
    fn a_last_line_torn_inside_a_character_keeps_the_lines_before_it() {
        let base = TestFolder::canonical("push-times-torn");
        let root = checkout(&base);
        // An append caught half-written: a branch named in Hangul, cut inside its last character.
        let torn = "push\t1765800100\tpass\t9\tfeat/한글".as_bytes();
        let mut bytes = RECORD.as_bytes().to_vec();
        bytes.extend_from_slice(&torn[..torn.len() - 1]);
        fs::write(root.join(".git").join(PUSH_TIMES_FILE), &bytes).unwrap();
        let read = read_push_times(&SystemConfigFs, &root);
        assert_eq!(read.status, PushTimesStatus::Read);
        assert_eq!(
            text(&read),
            format!("{RECORD}push\t1765800100\tpass\t9\tfeat/한")
        );
    }

    #[test]
    fn bytes_that_are_not_utf8_are_invalid() {
        let base = TestFolder::canonical("push-times-utf8");
        let root = checkout(&base);
        fs::write(root.join(".git").join(PUSH_TIMES_FILE), b"push\t\xff\xfe\n").unwrap();
        let read = read_push_times(&SystemConfigFs, &root);
        assert_eq!(read.status, PushTimesStatus::Invalid);
        assert_eq!(read.text, None);
    }
}
