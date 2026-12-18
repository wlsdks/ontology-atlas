use super::*;

fn repo_path(path: &str) -> WantedPath {
    WantedPath {
        key: path.to_string(),
        resolved: RepoPath::new(path).unwrap(),
        dating: Dating::NewestCommit,
    }
}

#[test]
fn the_walk_names_the_newest_commit_beside_its_time() {
    let scratch = crate::git::test_support::Scratch::new("evidence-newest-commit");
    scratch.commit("pay.md", "first");
    let first = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("other.md", "unrelated");
    let wanted = [repo_path("pay.md")];
    let last = last_changes(&scratch.work, &wanted).unwrap();
    let newest = last[0].as_ref().expect("pay.md is dated");
    assert_eq!(newest.commit.as_str(), first);
    assert!(!newest.committed_at.is_empty());
}

#[test]
fn a_path_written_as_pathspec_magic_hides_no_other_path() {
    // An exclude pattern drops the other path from the walk; malformed magic makes
    // Git refuse the whole walk. Read as names, neither touches the other date.
    for (index, planted) in [":!src", ":@x"].into_iter().enumerate() {
        let scratch = crate::git::test_support::Scratch::new(&format!("evidence-literal-{index}"));
        std::fs::create_dir_all(scratch.work.join("src")).unwrap();
        scratch.commit("src/pay.ts", "pay");
        let wanted = [repo_path("src/pay.ts"), repo_path(planted)];
        let last = last_changes(&scratch.work, &wanted).unwrap();
        assert!(
            last[0].is_some(),
            "{planted}: src/pay.ts keeps its change date"
        );
    }
}

/// One case of `tests/fixtures/document-dating-cases.json` replayed into a fresh repository:
/// the repository, and the commit hash of each step label.
pub(super) struct DatingCase {
    pub(super) name: String,
    pub(super) root: crate::test_folder::TestFolder,
    pub(super) labels: std::collections::HashMap<String, String>,
    pub(super) document: String,
    pub(super) code: String,
    pub(super) document_label: String,
    pub(super) code_label: String,
}

fn case_git(root: &std::path::Path, minute: usize, args: &[&str]) -> String {
    let at = format!("2026-01-01T00:{minute:02}:00Z");
    let out = std::process::Command::new("git")
        .args(args)
        .current_dir(root)
        .env("GIT_AUTHOR_DATE", &at)
        .env("GIT_COMMITTER_DATE", &at)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

pub(super) fn dating_cases(tag: &str) -> Vec<DatingCase> {
    let table: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../tests/fixtures/document-dating-cases.json"
    ))
    .unwrap();
    let document = table["document"].as_str().unwrap().to_string();
    let code = table["code"].as_str().unwrap().to_string();
    let mut out = Vec::new();
    for (index, case) in table["cases"].as_array().unwrap().iter().enumerate() {
        let root = crate::test_folder::TestFolder::canonical(&format!("dating-{tag}-{index}"));
        for setting in [
            ["init", "-q", "-b", "main"].as_slice(),
            &["config", "user.email", "test@example.invalid"],
            &["config", "user.name", "atlas test"],
            &["config", "commit.gpgsign", "false"],
            &["config", "core.autocrlf", "false"],
        ] {
            case_git(&root, 0, setting);
        }
        let mut labels = std::collections::HashMap::new();
        for (minute, step) in case["steps"].as_array().unwrap().iter().enumerate() {
            let minute = minute + 1;
            let label = |key: &str| labels.get(step[key].as_str().unwrap()).cloned().unwrap();
            if let Some(name) = step["commit"].as_str() {
                for (path, text) in step["files"].as_object().unwrap() {
                    let file = root.join(path);
                    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
                    std::fs::write(file, text.as_str().unwrap()).unwrap();
                    case_git(&root, minute, &["add", "--", path]);
                }
                case_git(&root, minute, &["commit", "-qm", name]);
                labels.insert(
                    name.to_string(),
                    case_git(&root, minute, &["rev-parse", "HEAD"]),
                );
            } else if step.get("revert").is_some() {
                let hash = label("revert");
                case_git(&root, minute, &["revert", "--no-edit", &hash]);
            } else if let Some(path) = step["restore"].as_str() {
                let hash = label("from");
                case_git(&root, minute, &["checkout", &hash, "--", path]);
                case_git(&root, minute, &["commit", "-qm", "restore"]);
            } else if step.get("reset").is_some() {
                let hash = label("reset");
                case_git(&root, minute, &["reset", "-q", "--hard", &hash]);
            } else if step.get("cherryPick").is_some() {
                let hash = label("cherryPick");
                case_git(&root, minute, &["cherry-pick", &hash]);
            }
            if let Some(name) = step["as"].as_str() {
                labels.insert(
                    name.to_string(),
                    case_git(&root, minute, &["rev-parse", "HEAD"]),
                );
            }
        }
        out.push(DatingCase {
            name: case["name"].as_str().unwrap().to_string(),
            root,
            labels,
            document: document.clone(),
            code: code.clone(),
            document_label: case["dates"]["document"].as_str().unwrap().to_string(),
            code_label: case["dates"]["code"].as_str().unwrap().to_string(),
        });
    }
    out
}

#[test]
fn the_desktop_walk_dates_documents_by_their_bytes_as_the_shared_cases_say() {
    for case in dating_cases("walk") {
        let wanted = [
            WantedPath {
                key: case.document.clone(),
                resolved: RepoPath::new(&case.document).unwrap(),
                dating: Dating::FirstCommitWithPresentBytes,
            },
            repo_path(&case.code),
        ];
        let last = last_changes(&case.root, &wanted).unwrap();
        let hash = |index: usize| {
            last[index]
                .as_ref()
                .map(|commit| commit.commit.as_str().to_string())
        };
        assert_eq!(
            hash(0),
            case.labels.get(&case.document_label).cloned(),
            "{}: document",
            case.name
        );
        assert_eq!(
            hash(1),
            case.labels.get(&case.code_label).cloned(),
            "{}: code",
            case.name
        );
    }
}

/// A vault folder Git cannot name (here a line break in its name) dates none of its documents:
/// the note of the same name at the repository's top has another history. A repository path still
/// dates, since it never went through the vault's place.
#[cfg(unix)]
#[test]
fn a_vault_git_cannot_name_dates_no_document_rather_than_the_repository_tops() {
    let scratch = crate::git::test_support::Scratch::new("evidence-unnameable");
    std::fs::create_dir_all(scratch.work.join("domains")).unwrap();
    scratch.commit("domains/sample.md", "the top's own note");
    let vault = scratch.work.join("odd\nname");
    std::fs::create_dir_all(vault.join("domains")).unwrap();
    std::fs::write(vault.join("domains/sample.md"), "the vault's note").unwrap();
    let vault = std::fs::canonicalize(&vault).unwrap();
    let _scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault));

    let rows = git_paths_last_change(
        vault.to_string_lossy().into_owned(),
        vec!["one.md".into()],
        vec!["domains/sample.md".into()],
    )
    .unwrap();
    let dated: Vec<(&str, bool)> = rows
        .iter()
        .map(|row| (row.path.as_str(), row.last_changed_at.is_some()))
        .collect();
    assert_eq!(dated, [("one.md", true)]);
}

mod since {
    use std::collections::BTreeMap;
    use std::path::Path;
    use std::sync::Mutex;

    use super::super::*;
    use crate::git::test_support::Scratch;
    use crate::test_folder::TestFolder;

    /// What `git log` was started for, one entry a walk.
    #[derive(Default)]
    struct Walks(Mutex<Vec<Vec<String>>>);

    impl Walks {
        fn take(&self) -> Vec<Vec<String>> {
            std::mem::take(&mut self.0.lock().unwrap())
        }

        fn date(
            &self,
            repository: &hardened_git::Repository,
            from: &hardened_git::CommitId,
            wanted: &[WantedPath],
        ) -> Result<Vec<Option<DatingCommit>>, GitReadError> {
            let paths = wanted.iter().map(|path| path.key.clone()).collect();
            self.0.lock().unwrap().push(paths);
            date_paths(repository, Some(from), wanted, DATING_WINDOW_COMMITS)
        }
    }

    /// A row as it is compared: the stamp is left out, because each run of the app makes its own.
    type Facts = (bool, bool, Option<String>, Option<String>);

    fn facts(row: &DatedRow) -> Facts {
        (
            row.change.exists,
            row.change.is_dir,
            row.change.last_changed_at.clone(),
            row.change.last_commit.clone(),
        )
    }

    /// The page's side of the command, keeping each row until Git names another history.
    #[derive(Default)]
    struct Page {
        vault: String,
        documents: Vec<String>,
        code: Vec<String>,
        history: Option<String>,
        rows: BTreeMap<(bool, String), (Facts, Option<String>)>,
    }

    impl Page {
        fn of(vault: &Path, documents: &[&str], code: &[&str]) -> Self {
            Self {
                vault: vault.to_string_lossy().into_owned(),
                documents: documents.iter().map(ToString::to_string).collect(),
                code: code.iter().map(ToString::to_string).collect(),
                ..Self::default()
            }
        }

        fn ask_once(&mut self, kept: &KeptDates, walk: Walk<'_>) -> Result<bool, String> {
            if self.history.is_none() {
                self.rows.clear();
            }
            let new = |paths: &[String], document: bool| {
                paths
                    .iter()
                    .filter(|path| !self.rows.contains_key(&(document, (*path).clone())))
                    .cloned()
                    .collect()
            };
            let seen = self.rows.iter().filter(|((document, _), _)| !document);
            let answer = dates_since(
                kept,
                &DatesAsked {
                    vault_path: self.vault.clone(),
                    history: self.history.clone(),
                    vault_paths: new(&self.documents, true),
                    repo_paths: new(&self.code, false),
                    seen_repo_paths: seen
                        .map(|((_, path), (_, stamp))| SeenPath {
                            path: path.clone(),
                            stamp: stamp.clone(),
                        })
                        .collect(),
                },
                walk,
            )?;
            self.history = answer.history;
            for row in answer.rows {
                let held = (facts(&row), row.stamp.clone());
                self.rows.insert((row.document, row.change.path), held);
            }
            Ok(answer.reset)
        }

        /// Asks until the answer stands under one history, and names what was walked for.
        fn ask(&mut self, kept: &KeptDates) -> Vec<Vec<String>> {
            let walks = Walks::default();
            let date =
                |repository: &hardened_git::Repository,
                 from: &hardened_git::CommitId,
                 wanted: &[WantedPath]| { walks.date(repository, from, wanted) };
            while self.ask_once(kept, &date).unwrap() {}
            walks.take()
        }

        fn shown(&self) -> BTreeMap<(bool, String), Facts> {
            let rows = self.rows.iter();
            rows.map(|(key, (facts, _))| (key.clone(), facts.clone()))
                .collect()
        }

        fn assert_equals_a_cold_read(&self, when: &str) {
            let mut cold = Page {
                vault: self.vault.clone(),
                documents: self.documents.clone(),
                code: self.code.clone(),
                ..Page::default()
            };
            cold.ask(&KeptDates::default());
            assert_eq!(self.shown(), cold.shown(), "{when}");
        }
    }

    fn granted(folders: &[&Path]) -> (crate::vault::grants::EnforcedScope, Vec<PathBuf>) {
        let real: Vec<PathBuf> = folders
            .iter()
            .map(|folder| std::fs::canonicalize(folder).unwrap())
            .collect();
        (crate::vault::grants::EnforcedScope::granting(&real), real)
    }

    /// A vault in `docs/`, two documents and two cited files, each changed twice.
    fn shop(name: &str) -> (Scratch, crate::vault::grants::EnforcedScope, Page) {
        let scratch = Scratch::new(name);
        std::fs::create_dir_all(scratch.work.join("docs")).unwrap();
        std::fs::create_dir_all(scratch.work.join("src")).unwrap();
        for text in ["first", "second"] {
            for file in ["docs/pay.md", "docs/ship.md", "src/pay.ts", "src/ship.ts"] {
                scratch.commit(file, &format!("{text} {file}"));
            }
        }
        let (scope, real) = granted(&[&scratch.work.join("docs")]);
        let page = Page::of(
            &real[0],
            &["pay.md", "ship.md"],
            &["src/pay.ts", "src/ship.ts", "src", "src/never.ts"],
        );
        (scratch, scope, page)
    }

    fn nothing() -> Vec<Vec<String>> {
        Vec::new()
    }

    #[test]
    fn a_second_ask_after_a_body_edit_starts_no_git_log() {
        let (scratch, _scope, mut page) = shop("since-body-edit");
        let kept = KeptDates::default();
        assert_eq!(page.ask(&kept).len(), 1, "the first ask walks once");
        std::fs::write(scratch.work.join("docs/pay.md"), "edited").unwrap();
        assert_eq!(page.ask(&kept), nothing());
        page.assert_equals_a_cold_read("after a body edit");

        // A page that reloaded holds nothing, and its first ask is answered from what Rust kept.
        let mut reloaded = Page::of(
            Path::new(&page.vault),
            &["pay.md", "ship.md"],
            &["src/pay.ts"],
        );
        assert_eq!(reloaded.ask(&kept), nothing());
        reloaded.assert_equals_a_cold_read("after a reload");
    }

    #[test]
    fn one_new_path_dates_one_path() {
        let (scratch, _scope, mut page) = shop("since-new-path");
        scratch.commit("docs/list.md", "a third document");
        let kept = KeptDates::default();
        page.ask(&kept);
        page.documents.push("list.md".to_string());
        assert_eq!(page.ask(&kept), [["list.md"]]);
        page.assert_equals_a_cold_read("after one new document");
    }

    #[test]
    fn a_commit_an_amend_and_a_checkout_equal_a_cold_read() {
        let (scratch, _scope, mut page) = shop("since-moves");
        let kept = KeptDates::default();
        page.ask(&kept);
        let moves: [(&str, &dyn Fn()); 6] = [
            ("a commit", &|| scratch.commit("src/pay.ts", "third")),
            ("an amend", &|| {
                std::fs::write(scratch.work.join("docs/pay.md"), "amended").unwrap();
                scratch.git(&["commit", "-qam", "amended"]);
                scratch.git(&["commit", "-q", "--amend", "-m", "amended again"]);
            }),
            ("a checkout", &|| {
                scratch.git(&["checkout", "-q", "-b", "older", "HEAD~3"]);
            }),
            ("a rebase", &|| {
                scratch.commit("src/ship.ts", "on the older branch");
                scratch.git(&["checkout", "-q", "main"]);
                scratch.commit("docs/ship.md", "on main");
                scratch.git(&["rebase", "-q", "older", "-X", "theirs"]);
            }),
            ("a reset", &|| {
                scratch.git(&["reset", "-q", "--soft", "HEAD~1"]);
            }),
            ("a replacement ref", &|| {
                // History now ends at the commit before the last two.
                scratch.git(&["replace", "--graft", "HEAD", "HEAD~2"]);
            }),
        ];
        for (name, make) in moves {
            let before = page.shown();
            make();
            assert!(!page.ask(&kept).is_empty(), "{name} walks again");
            assert_ne!(page.shown(), before, "{name} changes a date in this test");
            page.assert_equals_a_cold_read(name);
            assert_eq!(page.ask(&kept), nothing(), "a save after {name}");
        }
    }

    #[test]
    fn a_graft_file_and_a_deepened_shallow_clone_equal_a_cold_read() {
        let (scratch, _scope, mut page) = shop("since-grafts");
        let kept = KeptDates::default();
        page.ask(&kept);
        let before = page.shown();
        let [head, older] = ["HEAD", "HEAD~3"].map(|name| scratch.git(&["rev-parse", name]));
        std::fs::create_dir_all(scratch.work.join(".git/info")).unwrap();
        std::fs::write(
            scratch.work.join(".git/info/grafts"),
            format!("{head} {older}\n"),
        )
        .unwrap();
        page.ask(&kept);
        assert_ne!(page.shown(), before, "the graft hides two commits");
        page.assert_equals_a_cold_read("a graft file");
        std::fs::remove_file(scratch.work.join(".git/info/grafts")).unwrap();

        // Not `canonical`: Git for Windows creates no folder under a `\\?\` path.
        let folder = TestFolder::new("since-shallow");
        let origin = format!("file://{}", scratch.work.to_string_lossy());
        let clone = folder.join("clone");
        scratch.git(&[
            "clone",
            "-q",
            "--depth",
            "1",
            &origin,
            clone.to_str().unwrap(),
        ]);
        let (_scope, real) = granted(&[&clone.join("docs")]);
        let mut shallow = Page::of(&real[0], &["pay.md", "ship.md"], &["src/pay.ts"]);
        shallow.ask(&kept);
        let cut = shallow.shown();
        assert!(
            cut.values()
                .all(|(_, _, changed_at, commit)| changed_at.is_none() && commit.is_none()),
            "the one commit of the clone says nothing of when a file changed: {cut:?}"
        );
        let clone_text = clone.to_str().unwrap();
        scratch.git(&["-C", clone_text, "fetch", "-q", "--unshallow"]);
        shallow.ask(&kept);
        assert_ne!(shallow.shown(), cut, "the rest of history dates the files");
        shallow.assert_equals_a_cold_read("a shallow clone deepened");
    }

    #[test]
    fn two_open_folders_of_one_repository_never_share_a_date() {
        let (scratch, _scope, _) = shop("since-two-folders");
        std::fs::create_dir_all(scratch.work.join("notes")).unwrap();
        scratch.commit("notes/pay.md", "another document of the same name");
        let (_scope, real) = granted(&[&scratch.work.join("docs"), &scratch.work.join("notes")]);
        let kept = KeptDates::default();
        // The cited path of one folder is also the name of a document of the other.
        let mut docs = Page::of(&real[0], &["pay.md"], &["notes/pay.md"]);
        let mut notes = Page::of(&real[1], &["pay.md"], &["docs/pay.md"]);
        for _ in 0..2 {
            docs.ask(&kept);
            notes.ask(&kept);
            docs.assert_equals_a_cold_read("docs");
            notes.assert_equals_a_cold_read("notes");
        }
        assert_ne!(
            docs.shown()[&(true, "pay.md".to_string())],
            notes.shown()[&(true, "pay.md".to_string())]
        );
    }

    #[test]
    fn a_repository_without_commits_keeps_nothing_and_a_plain_folder_is_refused() {
        let folder = TestFolder::canonical("since-unborn");
        std::fs::write(folder.join("pay.md"), "pay").unwrap();
        let (_scope, real) = granted(&[&folder]);
        let kept = KeptDates::default();
        let mut page = Page::of(&real[0], &["pay.md"], &["pay.md"]);
        let refused = page.ask_once(&kept, &|_, _, _| Ok(Vec::new())).unwrap_err();
        assert!(refused.starts_with("git-repo-missing"), "{refused}");

        let git = |args: &[&str]| super::case_git(&folder, 1, args);
        git(&["init", "-q", "-b", "main"]);
        assert_eq!(page.ask(&kept), nothing());
        assert!(
            page.history.is_none(),
            "nothing may be kept without a commit"
        );
        page.assert_equals_a_cold_read("before the first commit");

        git(&["add", "pay.md"]);
        let identity = [
            "-c",
            "user.name=atlas",
            "-c",
            "user.email=t@example.invalid",
        ];
        git(&[&identity[..], &["commit", "-qm", "first"]].concat());
        page.ask(&kept);
        assert!(page.shown()[&(true, "pay.md".to_string())].2.is_some());
        page.assert_equals_a_cold_read("after the first commit");

        std::fs::remove_dir_all(folder.join(".git")).unwrap();
        assert!(page.ask_once(&kept, &|_, _, _| Ok(Vec::new())).is_err());
    }

    #[test]
    fn history_that_moves_during_the_walk_leaves_no_row_and_keeps_nothing() {
        let (scratch, _scope, mut page) = shop("since-moved-midway");
        let kept = KeptDates::default();
        let reset = page
            .ask_once(&kept, &|repository, from, wanted| {
                let dates = date_paths(repository, Some(from), wanted, DATING_WINDOW_COMMITS);
                scratch.commit("docs/pay.md", "committed while the walk ran");
                dates
            })
            .unwrap();
        assert!(reset && page.rows.is_empty() && page.history.is_none());
        assert_eq!(page.ask(&kept).len(), 1, "everything is read again");
        page.assert_equals_a_cold_read("after a commit during the walk");
    }

    #[test]
    fn history_that_moves_and_comes_back_during_the_walk_keeps_the_dates_of_where_it_stands() {
        let (scratch, _scope, mut page) = shop("since-moved-and-back");
        scratch.git(&["checkout", "-q", "-b", "other"]);
        scratch.commit("docs/pay.md", "on the other branch");
        scratch.commit("src/pay.ts", "on the other branch");
        scratch.git(&["checkout", "-q", "main"]);
        let kept = KeptDates::default();
        let reset = page
            .ask_once(&kept, &|repository, from, wanted| {
                scratch.git(&["checkout", "-q", "other"]);
                let dates = date_paths(repository, Some(from), wanted, DATING_WINDOW_COMMITS);
                scratch.git(&["checkout", "-q", "main"]);
                dates
            })
            .unwrap();
        assert!(!reset && page.history.is_some());
        page.assert_equals_a_cold_read("after a checkout there and back during the walk");
        assert_eq!(page.ask(&kept), nothing(), "and those dates are kept");
    }

    #[test]
    fn a_cited_file_written_deleted_or_turned_into_a_folder_is_reported_without_a_walk() {
        let (scratch, _scope, mut page) = shop("since-working-tree");
        let pay = scratch.work.join("src/pay.ts");
        let kept = KeptDates::default();
        page.ask(&kept);
        let stamp = |page: &Page| page.rows[&(false, "src/pay.ts".to_string())].1.clone();
        assert_eq!(
            stamp(&page),
            None,
            "a file this new is always compared again"
        );

        std::fs::remove_file(&pay).unwrap();
        assert_eq!(page.ask(&kept), nothing());
        assert_eq!(stamp(&page).as_deref(), Some("gone"));
        page.assert_equals_a_cold_read("after a deletion");

        std::fs::create_dir(&pay).unwrap();
        assert_eq!(page.ask(&kept), nothing());
        assert_eq!(stamp(&page).as_deref(), Some("folder"));
        page.assert_equals_a_cold_read("after a folder took its place");

        std::fs::remove_dir(&pay).unwrap();
        std::fs::write(&pay, "written again").unwrap();
        assert_eq!(page.ask(&kept), nothing());
        page.assert_equals_a_cold_read("after it was written again");
    }

    #[test]
    fn a_file_has_a_stamp_once_settled_and_another_one_when_it_is_written() {
        let (scratch, _scope, _) = shop("since-stamps");
        let kept = KeptDates::default();
        let disk = WorkingFiles::of(&scratch.work, &kept);
        let path = RepoPath::new("src/pay.ts").unwrap();
        assert_eq!(disk.stamp(&path), None, "written a moment ago");
        let later = now_nanoseconds() + 2 * confined_files::SETTLE_NANOSECONDS;
        let settled = disk.stamp_at(&path, later);
        assert!(settled.is_some());
        assert_eq!(disk.stamp_at(&path, later), settled);
        std::fs::write(scratch.work.join("src/pay.ts"), "edited").unwrap();
        let rewritten = disk.stamp_at(&path, later);
        assert!(rewritten.is_some() && rewritten != settled);
    }

    /// The answers about a file outside must not depend on it: not on whether it is there, and not
    /// on whether it was written.
    #[cfg(unix)]
    #[test]
    fn a_link_that_leaves_the_repository_says_nothing_about_the_file_it_leads_to() {
        use std::os::unix::fs::symlink;

        let (scratch, _scope, page) = shop("since-planted-link");
        let outside = TestFolder::canonical("since-planted-link-outside");
        std::fs::write(outside.join("there.txt"), "planted").unwrap();
        for (link, target) in [
            ("src/folder", outside.to_path_buf()),
            ("src/file", outside.join("there.txt")),
            ("src/dangling", outside.join("absent.txt")),
        ] {
            symlink(target, scratch.work.join(link)).unwrap();
        }
        let planted = [
            "src/folder/there.txt",
            "src/folder/absent.txt",
            "src/folder",
            "src/file",
            "src/dangling",
        ];
        let kept = KeptDates::default();
        let disk = WorkingFiles::of(&scratch.work, &kept);
        let later = now_nanoseconds() + 2 * confined_files::SETTLE_NANOSECONDS;
        let answers = || {
            // The names as a page that holds rows for them sends them, with another stamp.
            let seen = |path: &&str| SeenPath {
                path: (*path).to_string(),
                stamp: Some("another".to_string()),
            };
            let asked = DatesAsked {
                vault_path: page.vault.clone(),
                history: None,
                vault_paths: Vec::new(),
                repo_paths: Vec::new(),
                seen_repo_paths: planted.iter().map(seen).collect(),
            };
            let rows = dates_since(&kept, &asked, &|repository, from, wanted| {
                date_paths(repository, Some(from), wanted, DATING_WINDOW_COMMITS)
            })
            .unwrap()
            .rows;
            let named = planted.iter().map(ToString::to_string).collect();
            let batch = git_paths_last_change(page.vault.clone(), named, Vec::new()).unwrap();
            assert_eq!((rows.len(), batch.len()), (planted.len(), planted.len()));
            let stamps = planted.map(|path| disk.stamp_at(&RepoPath::new(path).unwrap(), later));
            let listed = batch.iter().map(|row| (row.exists, row.is_dir));
            let followed = rows.iter().map(|row| (facts(row), row.stamp.clone()));
            (
                listed.collect::<Vec<_>>(),
                followed.collect::<Vec<_>>(),
                stamps,
            )
        };

        let before = answers();
        let (listed, followed, stamps) = &before;
        assert!(
            listed.iter().all(|row| *row == listed[0]),
            "a link is answered alike whatever it leads to: {listed:?}"
        );
        assert!(followed.iter().all(|row| *row == followed[0]));
        assert!(stamps.iter().all(|stamp| *stamp == stamps[0]));
        assert_eq!(
            listed[0],
            (true, false),
            "not looked at, so not called gone"
        );

        std::fs::write(outside.join("there.txt"), "written again, longer").unwrap();
        std::fs::write(outside.join("absent.txt"), "now here").unwrap();
        assert_eq!(answers(), before, "after both files outside changed");
    }

    #[test]
    fn a_hostile_name_the_page_says_it_holds_gets_no_row() {
        let (scratch, _scope, page) = shop("since-hostile-seen");
        let outside = scratch.work.join("../outside.txt");
        std::fs::write(&outside, "planted").unwrap();
        let absolute = std::fs::canonicalize(&outside).unwrap();
        let hostile = [
            "../outside.txt",
            "src/../../outside.txt",
            absolute.to_str().unwrap(),
            "src\\..\\..\\outside.txt",
            "-p",
            "a\nb",
            "",
        ];
        let asked = DatesAsked {
            vault_path: page.vault.clone(),
            history: None,
            vault_paths: Vec::new(),
            repo_paths: Vec::new(),
            seen_repo_paths: hostile
                .iter()
                .map(|path| SeenPath {
                    path: (*path).to_string(),
                    stamp: None,
                })
                .collect(),
        };
        let answer = dates_since(&KeptDates::default(), &asked, &|_, _, _| Ok(Vec::new()));
        assert!(answer.unwrap().rows.is_empty());
    }

    /// `PathBuf::push` starts over at a drive or a root, so a part that names one is not a name.
    #[test]
    fn a_part_that_is_not_one_plain_name_is_not_looked_at() {
        let (scratch, _scope, _) = shop("since-plain-parts");
        let at = |path: &str| entry_at(&scratch.work, &RepoPath::new(path).unwrap());
        assert_eq!(at("."), RepoEntry::Folder);
        assert_eq!(at("src//pay.ts"), RepoEntry::File);
        assert_eq!(at("src/pay.ts/below.ts"), RepoEntry::Gone);
        if cfg!(windows) {
            assert_eq!(at("C:/Windows"), RepoEntry::Unread);
            assert_eq!(at("src/C:"), RepoEntry::Unread);
        }
    }

    #[test]
    fn a_name_that_leaves_the_repository_gets_no_row() {
        let (_scratch, _scope, mut page) = shop("since-refused");
        page.documents = vec!["../src/pay.ts".to_string()];
        page.code = ["../outside.ts", "/etc/hosts", "-p", "a\nb"]
            .map(String::from)
            .to_vec();
        assert_eq!(page.ask(&KeptDates::default()), nothing());
        assert!(page.rows.is_empty());
    }
}
