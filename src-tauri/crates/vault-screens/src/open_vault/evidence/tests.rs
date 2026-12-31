//! The held folder, a real repository and the answer a screen gets, without the bridge.

use std::path::Path;

use folder_answers::evidence::{DocDatesQuestion, DocDatesReply, EvidenceReply};
use open_folder::{Cancellation, FolderMessage, OpenFolder};

use super::*;

fn git(root: &Path, minute: u32, args: &[&str]) {
    let at = format!("2026-09-01T00:{minute:02}:00Z");
    let ran = std::process::Command::new("git")
        .args([
            "-c",
            "user.name=atlas test",
            "-c",
            "user.email=test@example.invalid",
        ])
        .args(["-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(root)
        .env("GIT_AUTHOR_DATE", &at)
        .env("GIT_COMMITTER_DATE", &at)
        .output()
        .unwrap();
    assert!(ran.status.success(), "git {args:?}");
}

pub(super) fn commit(root: &Path, minute: u32, files: &[(&str, &str)]) {
    for (path, text) in files {
        let file = root.join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
        git(root, minute, &["add", "--", path]);
    }
    git(root, minute, &["commit", "-qm", "change"]);
}

pub(super) const PAY: &str = "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\n";
const SHIP: &str = "---\nkind: capability\ntitle: Ship\npath: src/ship.ts\n---\n";

fn rows(vault: &Path) -> EvidenceRows {
    let mut folder = OpenFolder::new(granted_vault::GrantedVault::at(vault).open().unwrap(), 1);
    folder.open(&Cancellation::default(), &mut |_: FolderMessage| {});
    EvidenceRows::of(&folder)
}

fn read(kept: &KeptDates, vault: &Path) -> GitRead {
    GitRead::of(kept, vault, &rows(vault)).expect("history stood still")
}

#[test]
fn a_screen_learns_which_notes_fell_behind_their_code() {
    let root = test_folder::TestFolder::canonical("evidence-answer");
    test_git_settings::repository(&root, &[]);
    commit(
        &root,
        1,
        &[("src/pay.ts", "pay(1)\n"), ("src/ship.ts", "ship(1)\n")],
    );
    commit(&root, 2, &[("docs/pay.md", PAY), ("docs/ship.md", SHIP)]);
    let kept = KeptDates::default();
    let vault = root.join("docs");

    let states = |read: &GitRead| evidence(&kept, read, &GitEvidence::States);
    let fresh = read(&kept, &vault);
    let EvidenceReply::Measured {
        current, changed, ..
    } = states(&fresh)
    else {
        panic!("a measured answer");
    };
    assert_eq!((current.len(), changed.len()), (2, 0));

    commit(
        &root,
        3,
        &[
            ("src/pay.ts", "pay(2)\n"),
            ("src/ship.ts", "// Ships.\nship(1)\n"),
        ],
    );
    let moved = read(&kept, &vault);
    let EvidenceReply::Measured {
        current, changed, ..
    } = states(&moved)
    else {
        panic!("a measured answer");
    };
    assert_eq!(current.len(), 1);
    assert_eq!(changed[0].path, "src/pay.ts");
    let EvidenceReply::StaleNotes { notes } = evidence(&kept, &moved, &GitEvidence::StaleNotes)
    else {
        panic!("stale notes");
    };
    assert_eq!(notes[0].path, "pay.md");
}

#[test]
fn the_next_run_reads_what_this_one_left_in_the_folders_index() {
    let root = test_folder::TestFolder::indexed("evidence-next-run");
    test_git_settings::repository(&root, &[]);
    commit(
        &root,
        1,
        &[("src/pay.ts", "pay(1)\n"), ("docs/pay.md", PAY)],
    );
    let vault = root.join("docs");
    let left = || vault_index::read_kept_history(&vault).unwrap();
    let kept = KeptDates::default();
    read(&kept, &vault);
    assert!(left().is_none(), "no index stands yet");

    let progress = vault_index::Progress::default();
    let check = vault_index::Check::IfInterrupted;
    vault_index::sync(&vault, &["pay.md".to_string()], &progress, check).unwrap();
    read(&kept, &vault);
    let first = left().expect("the same dates, once there is an index to leave them in");

    commit(&root, 2, &[("src/pay.ts", "pay(2)\n")]);
    let next = read(&KeptDates::default(), &vault);
    let code = &code_facts(Some(&next))[0].cited["src/pay.ts"];
    assert_eq!(
        code.last_changed_at.as_deref(),
        Some("2026-09-01T00:02:00Z")
    );
    assert_ne!(left().unwrap(), first);
}

/// The page lists a project whose README moved, though no scheduled recheck takes one.
#[test]
fn moved_code_is_told_of_a_project_too() {
    let root = test_folder::TestFolder::canonical("evidence-moved-code");
    git(&root, 0, &["init", "-q", "-b", "main"]);
    commit(&root, 1, &[("README.md", "# Shop\n")]);
    let shop = "---\nkind: project\ntitle: Shop\npath: README.md\n---\n";
    commit(&root, 2, &[("docs/shop.md", shop)]);
    commit(&root, 3, &[("README.md", "# The shop\n")]);
    let kept = KeptDates::default();
    let read = read(&kept, &root.join("docs"));
    let slugs = |question| {
        let EvidenceReply::StaleNotes { notes } = evidence(&kept, &read, &question) else {
            panic!("stale notes");
        };
        notes.into_iter().map(|note| note.slug).collect::<Vec<_>>()
    };
    assert_eq!(slugs(GitEvidence::MovedCode), ["shop"]);
    assert!(slugs(GitEvidence::StaleNotes).is_empty());
}

/// A folder of thousands of plain notes must not hold back what the map says of its few concepts.
#[test]
fn the_answer_about_cited_code_does_not_date_the_notes_that_cite_none() {
    let root = test_folder::TestFolder::canonical("evidence-plain-notes");
    test_git_settings::repository(&root, &[]);
    let plain = "---\ntitle: Plain\n---\n";
    commit(
        &root,
        1,
        &[
            ("src/pay.ts", "pay(1)\n"),
            ("docs/a.md", plain),
            ("docs/pay.md", PAY),
        ],
    );
    let kept = KeptDates::default();
    let vault = root.join("docs");
    let dated = |facts: &GitFacts| {
        let mut paths: Vec<String> = facts.documents.keys().cloned().collect();
        paths.sort();
        paths
    };
    assert_eq!(
        dated(&read(&kept, &vault).history.unwrap().facts),
        ["pay.md"]
    );
    let read_dates = DatesRead::of(&kept, &vault, rows(&vault)).expect("history stood still");
    assert_eq!(
        dated(read_dates.facts.as_ref().unwrap()),
        ["a.md", "pay.md"]
    );
    let answer = doc_dates(
        &read_dates.rows,
        read_dates.facts.as_ref(),
        &DocDatesQuestion::Dates,
    );
    let DocDatesReply::Dates { commits } = answer else {
        panic!("dates");
    };
    assert_eq!(commits[0].notes, [0, 1]);
}

/// A map in one repository and its code in another. After the map: Pay changed, Ship changed in a
/// comment, Old was deleted, Still stayed and Never was never there.
fn plant_map_beside_code(map: &Path, code: &Path) {
    test_git_settings::repository(map, &[]);
    test_git_settings::repository(code, &[]);
    commit(
        code,
        1,
        &[
            ("src/pay.ts", "pay(1)\n"),
            ("src/ship.ts", "ship(1)\n"),
            ("src/old.ts", "old(1)\n"),
            ("src/still.ts", "still(1)\n"),
        ],
    );
    let cites = |title: &str, path: &str| {
        format!("---\nkind: capability\ntitle: {title}\npath: {path}\n---\n")
    };
    let (still, old, never) = (
        cites("Still", "src/still.ts"),
        cites("Old", "src/old.ts"),
        cites("Never", "src/never.ts"),
    );
    commit(
        map,
        2,
        &[
            ("docs/shop.md", "---\nkind: project\ntitle: Shop\n---\n"),
            ("docs/pay.md", PAY),
            ("docs/ship.md", SHIP),
            ("docs/still.md", &still),
            ("docs/old.md", &old),
            ("docs/never.md", &never),
        ],
    );
    commit(
        code,
        3,
        &[
            ("src/pay.ts", "pay(2)\n"),
            ("src/ship.ts", "// Ships.\nship(1)\n"),
        ],
    );
    git(code, 4, &["rm", "-q", "src/old.ts"]);
    git(code, 4, &["commit", "-qm", "delete"]);
}

fn git_says(root: &Path, args: &[&str]) -> Option<String> {
    let mut asked = std::process::Command::new("git");
    let said = asked.args(args).current_dir(root).output().unwrap();
    let text = String::from_utf8(said.stdout).unwrap().trim().to_string();
    said.status.success().then_some(text)
}

/// The code is connected for the project. The map's own repository holds none of the cited files,
/// and must not be searched for them.
#[test]
fn cited_code_is_looked_for_in_the_connected_folder_s_repository() {
    let map = test_folder::TestFolder::canonical("evidence-map");
    let code = test_folder::TestFolder::canonical("evidence-code");
    plant_map_beside_code(&map, &code);
    let vault = map.join("docs");
    let kept = KeptDates::default();
    let mut folder = OpenFolder::new(granted_vault::GrantedVault::at(&vault).open().unwrap(), 1);
    folder.open(&Cancellation::default(), &mut |_: FolderMessage| {});
    let title_at = |at: u32| folder.concepts()[at as usize].title.to_string();
    let measured = || {
        let read = read(&kept, &vault);
        let EvidenceReply::Measured {
            current,
            changed,
            sources,
            ..
        } = evidence(&kept, &read, &GitEvidence::States)
        else {
            panic!("a measured answer");
        };
        let current: Vec<String> = current.into_iter().map(title_at).collect();
        (current, changed, sources)
    };

    let (current, changed, sources) = measured();
    assert!(current.is_empty() && changed.iter().all(|changed| changed.gone));
    assert_eq!(
        sources.len(),
        1,
        "with none connected, the map's own repository"
    );

    git_calls::test_git::connect(&vault, &[("shop", &code)]);
    let (mut current, changed, sources) = measured();
    current.sort();
    assert_eq!(current, ["Ship", "Still"], "only a comment changed in Ship");
    let of = |title: &str| {
        let mut found = changed.iter();
        let found = found.find(|changed| title_at(changed.concept) == title);
        found.expect("a changed concept")
    };
    assert_eq!(changed.len(), 3);
    assert!(!of("Pay").gone);
    let moved_by = git_says(&code, &["rev-parse", "HEAD~1"]);
    assert_eq!(of("Pay").commit, moved_by);
    assert!(of("Old").gone);
    let deleted_at = of("Old").changed_at.as_deref().unwrap();
    assert!(
        deleted_at.starts_with("2026-09-01T00:04:00"),
        "{deleted_at}"
    );
    assert!(of("Never").gone && of("Never").changed_at.is_none());
    let searched = &sources[of("Never").source as usize];
    assert_eq!(Path::new(&searched.root), &**code);
    assert!(searched.connected && searched.cited && !sources[0].cited);

    let EvidenceReply::StaleNotes { notes } =
        evidence(&kept, &read(&kept, &vault), &GitEvidence::StaleNotes)
    else {
        panic!("stale notes");
    };
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0].source.as_deref(), Some(&*searched.root));
    let compared_from = notes[0].compared_from.as_deref().unwrap();
    let first = git_says(&code, &["rev-parse", "HEAD~2"]);
    assert_eq!(
        Some(compared_from),
        first.as_deref(),
        "as the code stood then"
    );
}

/// Files of a connected folder that cannot be read are not looked for around the map instead.
#[test]
fn a_connected_folder_out_of_reach_leaves_its_concepts_unknown() {
    let map = test_folder::TestFolder::canonical("evidence-unreached");
    test_git_settings::repository(&map, &[]);
    let shop = "---\nkind: project\ntitle: Shop\n---\n";
    commit(&map, 1, &[("docs/shop.md", shop), ("docs/pay.md", PAY)]);
    let vault = map.join("docs");
    let kept = KeptDates::default();
    let sources = || {
        let answer = evidence(&kept, &read(&kept, &vault), &GitEvidence::States);
        let EvidenceReply::Measured {
            current,
            changed,
            untold,
            sources,
        } = answer
        else {
            panic!("a measured answer");
        };
        assert!(current.is_empty() && changed.is_empty());
        let named = untold.iter().map(|untold| &sources[untold.source as usize]);
        assert!(named.eq(sources.iter().filter(|source| source.cited)));
        let cited = sources.into_iter().filter(|source| source.cited);
        cited
            .map(|source| (source.root, source.reached))
            .collect::<Vec<_>>()
    };
    git_calls::test_git::connect(&vault, &[("shop", Path::new("/no/such/folder"))]);
    assert_eq!(sources(), [("/no/such/folder".to_string(), false)]);
    let record = vault.join(project_source::SOURCE_STATE_RELATIVE_PATH);
    std::fs::write(record, "{").unwrap();
    assert_eq!(sources(), [(String::new(), false)]);
}

#[test]
fn a_folder_in_no_repository_is_unreadable_unless_no_note_cites_code() {
    let root = test_folder::TestFolder::canonical("evidence-loose");
    std::fs::write(
        root.join("plain.md"),
        "---\nkind: domain\ntitle: Plain\n---\n",
    )
    .unwrap();
    let kept = KeptDates::default();
    let answer = |question| evidence(&kept, &read(&kept, &root), &question);
    assert_eq!(answer(GitEvidence::States), EvidenceReply::NoPaths);
    std::fs::write(root.join("pay.md"), PAY).unwrap();
    assert_eq!(answer(GitEvidence::States), EvidenceReply::Unreadable);
    assert_eq!(answer(GitEvidence::StaleNotes), EvidenceReply::Unreadable);
}

/// The palette's Code changed asks the read the screens share the recheck line's own question and
/// nothing else: it marks exactly the concepts whose notes `StaleNotes` lists, and a read with no
/// history is not compared rather than asked again.
#[test]
fn code_changed_marks_what_the_recheck_line_lists_from_the_same_read() {
    let root = test_folder::TestFolder::canonical("evidence-code-changed");
    test_git_settings::repository(&root, &[]);
    commit(
        &root,
        1,
        &[("src/pay.ts", "pay(1)\n"), ("src/ship.ts", "ship(1)\n")],
    );
    commit(&root, 2, &[("docs/pay.md", PAY), ("docs/ship.md", SHIP)]);
    commit(&root, 3, &[("src/pay.ts", "pay(2)\n")]);
    let kept = KeptDates::default();
    let vault = root.join("docs");
    let mut folder = OpenFolder::new(granted_vault::GrantedVault::at(&vault).open().unwrap(), 1);
    folder.open(&Cancellation::default(), &mut |_: FolderMessage| {});
    let sources: Vec<Option<Arc<str>>> = folder
        .concepts()
        .iter()
        .map(|concept| concept.has_own_document.then(|| concept.source.clone()))
        .collect();
    let titles: Vec<&str> = folder.concepts().iter().map(|c| &*c.title).collect();
    let read = GitRead::of(&kept, &vault, &EvidenceRows::of(&folder)).expect("history stood still");

    let EvidenceReply::StaleNotes { notes } = evidence(&kept, &read, &GitEvidence::StaleNotes)
    else {
        panic!("stale notes");
    };
    let listed: Vec<&str> = notes.iter().map(|note| note.slug.as_str()).collect();
    let marked = code_changed(&kept, &read, &sources).expect("compared");
    let kept_titles: Vec<&str> = titles
        .iter()
        .zip(marked.iter())
        .filter_map(|(title, marked)| marked.then_some(*title))
        .collect();
    assert_eq!(kept_titles, ["Pay"]);
    assert_eq!(
        sources
            .iter()
            .zip(marked.iter())
            .filter_map(|(source, marked)| marked.then(|| source.as_deref()).flatten())
            .collect::<Vec<_>>(),
        listed
    );

    let loose = GitRead {
        history: None,
        ..read
    };
    assert_eq!(
        code_changed(&kept, &loose, &sources),
        Err(GitUnknown::NotCompared)
    );
}

/// `id Reason` for each path as the app answers it, or an empty text.
fn holders(held: &HeldFileConcepts, paths: &[&Path]) -> Vec<String> {
    holders_after(held, None, paths)
}

/// As [`holders`], with what `read` says commits moved.
fn holders_after(held: &HeldFileConcepts, read: Option<&GitRead>, paths: &[&Path]) -> Vec<String> {
    let paths: Vec<String> = paths
        .iter()
        .map(|path| path.to_string_lossy().into_owned())
        .collect();
    let EvidenceReply::ConceptsOf { files } = held.answer(code_facts(read), &paths, None, None)
    else {
        panic!("concepts");
    };
    let told = |answer: FileAnswer| match answer {
        FileAnswer::Touches { marks } => {
            let marks = marks.iter();
            let one = marks.map(|mark| format!("{} {:?}", mark.concept, mark.reason));
            one.collect::<Vec<_>>().join(", ")
        }
        FileAnswer::NoConcept | FileAnswer::NotLookedAt { .. } => String::new(),
    };
    files.into_iter().map(told).collect()
}

fn held_file_concepts(vault: &Path) -> HeldFileConcepts {
    let folders = Arc::new(HeldCodeFolders::of(vault));
    let rows = rows(vault);
    HeldFileConcepts {
        concepts: FileConcepts::of(&rows, folders.choice()),
        rows,
        folders,
    }
}

#[test]
fn a_file_in_a_worktree_made_later_has_its_concept_and_keeps_it_once_the_worktree_is_gone() {
    let root = test_folder::TestFolder::canonical("file-concepts");
    let repo = root.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    test_git_settings::repository(&repo, &[]);
    commit(
        &repo,
        1,
        &[("map/capabilities/pay.md", PAY), ("src/pay.ts", "pay(1)\n")],
    );
    let held = held_file_concepts(&repo.join("map"));
    let (inside, beside) = (repo.join(".trees/one"), root.join("two"));
    let asked = [
        &*repo.join("src/pay.ts"),
        &*inside.join("src/pay.ts"),
        &*beside.join("src/pay.ts"),
        &*root.join("other/src/pay.ts"),
        &*beside.join("map/capabilities/pay.md"),
    ];
    let (pay, note) = ("capability:pay Path", "capability:pay Document");
    assert_eq!(holders(&held, &asked), [pay, "", "", "", ""]);

    for (branch, folder) in [("one", ".trees/one"), ("two", "../two")] {
        git(&repo, 2, &["worktree", "add", "-q", "-b", branch, folder]);
    }
    assert_eq!(holders(&held, &asked), [pay, pay, pay, "", note]);

    git(&repo, 3, &["worktree", "remove", "--force", "../two"]);
    assert_eq!(holders(&held, &asked), [pay, pay, pay, "", note]);
}

#[test]
fn a_file_a_commit_moved_is_cited_by_the_name_its_concept_still_has() {
    let root = test_folder::TestFolder::canonical("file-concepts-renamed");
    let repo = root.join("repo");
    plant_shop(&repo);
    commit(&repo, 2, &[("lib/other.ts", "other(1)\n")]);
    git(&repo, 3, &["mv", "src/pay.ts", "lib/pay.ts"]);
    git(&repo, 3, &["commit", "-qm", "move"]);
    let vault = repo.join("map");
    let held = held_file_concepts(&vault);
    let read = read(&KeptDates::default(), &vault);
    let paths = [
        &*repo.join("lib/pay.ts"),
        &*repo.join("src/pay.ts"),
        &*repo.join("lib/other.ts"),
    ];
    assert_eq!(
        holders_after(&held, Some(&read), &paths),
        [PAY_HELD, PAY_HELD, ""]
    );
    assert_eq!(holders(&held, &paths), ["", PAY_HELD, ""]);
}

#[test]
fn a_folder_in_no_repository_is_its_own_code_folder() {
    let root = test_folder::TestFolder::canonical("file-concepts-plain");
    std::fs::create_dir_all(root.join("capabilities")).unwrap();
    std::fs::write(root.join("capabilities/pay.md"), PAY).unwrap();
    let held = held_file_concepts(&root);
    assert_eq!(
        holders(&held, &[&root.join("src/pay.ts"), Path::new("src/pay.ts")]),
        ["capability:pay Path", "capability:pay Path"]
    );
}

/// A repository with a map and the file its one concept names, for worktrees to be made of.
fn plant_shop(repo: &Path) {
    std::fs::create_dir_all(repo).unwrap();
    test_git_settings::repository(repo, &[]);
    commit(
        repo,
        1,
        &[("map/capabilities/pay.md", PAY), ("src/pay.ts", "pay(1)\n")],
    );
}

const PAY_HELD: &str = "capability:pay Path";

/// Git makes a worktree's record, then writes in it where the worktree lies.
#[test]
fn a_worktree_asked_about_while_git_makes_it_has_its_concept_a_second_later() {
    let root = test_folder::TestFolder::canonical("file-concepts-half-made");
    let repo = root.join("repo");
    plant_shop(&repo);
    let held = held_file_concepts(&repo.join("map"));
    let asked = [&*repo.join(".trees/one/src/pay.ts")];
    assert_eq!(holders(&held, &asked), [""]);
    git(
        &repo,
        2,
        &["worktree", "add", "-q", "-b", "one", ".trees/one"],
    );
    let place = repo.join(".git/worktrees/one/gitdir");
    let unwritten = repo.join(".git/worktrees/one/gitdir.lock");
    std::fs::rename(&place, &unwritten).unwrap();
    assert_eq!(holders(&held, &asked), [""]);
    std::fs::rename(&unwritten, &place).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(1100));
    assert_eq!(holders(&held, &asked), [PAY_HELD]);
}

#[test]
fn a_moved_worktree_is_found_where_it_lies_now() {
    let root = test_folder::TestFolder::canonical("file-concepts-moved");
    let repo = root.join("repo");
    plant_shop(&repo);
    git(&repo, 2, &["worktree", "add", "-q", "-b", "one", "../one"]);
    let held = held_file_concepts(&repo.join("map"));
    assert_eq!(holders(&held, &[&root.join("one/src/pay.ts")]), [PAY_HELD]);
    git(&repo, 3, &["worktree", "move", "../one", "../two"]);
    std::thread::sleep(std::time::Duration::from_millis(1100));
    assert_eq!(holders(&held, &[&root.join("two/src/pay.ts")]), [PAY_HELD]);
}

/// The map's repository had a worktree there; the connected code's has one now, and the map's concept
/// says nothing of that repository.
#[test]
fn a_worktree_folder_used_again_by_another_repository_is_that_one_s() {
    let root = test_folder::TestFolder::canonical("file-concepts-reused");
    let (repo, code) = (root.join("repo"), root.join("code"));
    plant_shop(&repo);
    let shop = "---\nkind: project\ntitle: Shop\n---\n";
    commit(&repo, 2, &[("map/projects/shop.md", shop)]);
    std::fs::create_dir_all(&code).unwrap();
    test_git_settings::repository(&code, &[]);
    commit(&code, 1, &[("src/pay.ts", "pay(1)\n")]);
    git_calls::test_git::connect(&repo.join("map"), &[("projects/shop", &code)]);

    git(&repo, 3, &["worktree", "add", "-q", "-b", "one", "../one"]);
    let held = held_file_concepts(&repo.join("map"));
    let asked = [&*root.join("one/src/pay.ts")];
    assert_eq!(holders(&held, &asked), [PAY_HELD]);
    git(&repo, 4, &["worktree", "remove", "--force", "../one"]);
    assert_eq!(holders(&held, &asked), [PAY_HELD]);
    git(&code, 5, &["worktree", "add", "-q", "-b", "one", "../one"]);
    assert_eq!(holders(&held, &asked), [""]);
}

#[test]
fn a_folder_the_window_let_go_is_not_answered_for_from_what_was_kept() {
    let root = test_folder::TestFolder::canonical("file-concepts-let-go");
    std::fs::write(root.join("pay.md"), PAY).unwrap();
    let folders = HeldFolders::default();
    let window = "file-concepts-let-go";
    let open = |open_id: u32| {
        let vault = granted_vault::GrantedVault::at(&root).open().unwrap();
        let hears = Box::new(|_: FolderMessage| {});
        let going = Arc::new(Cancellation::default());
        folders.start(window, vault, open_id, going, hears).unwrap()
    };
    let ask = |at: OpenVaultIdentity| {
        let asked = file_concepts(&folders, window, at, 0);
        tauri::async_runtime::block_on(asked).map(|_| ())
    };
    let first = open(1);
    assert_eq!(ask(first), Ok(()));
    assert_eq!(ask(first), Ok(()));
    let second = open(2);
    assert_eq!(ask(first), Err("stale-open".to_string()));
    assert_eq!(ask(second), Ok(()));
    folders.forget_window(window);
    assert_eq!(ask(second), Err("stale-open".to_string()));
}

/// The folder the code of a concept in `map` is looked for in.
fn code_folder(map: &Path) -> ConceptCodeFolder {
    let code = CodeSources::of_any(map);
    code.folder(rows(map).source_of("capabilities/new", &code.choice))
}

fn connect(map: &Path, folders: &[&Path]) {
    let bindings: Vec<_> = folders
        .iter()
        .map(|folder| {
            serde_json::json!({
                "projectSlug": "shop", "sourceId": "any", "rootPath": folder, "kind": "git",
                "boundAt": "2026-12-24T00:00:00.000Z",
            })
        })
        .collect();
    let record = serde_json::json!({ "contractVersion": 1, "bindings": bindings });
    std::fs::create_dir_all(map.join(".ontology-atlas")).unwrap();
    std::fs::write(
        map.join(".ontology-atlas/project-sources.json"),
        record.to_string(),
    )
    .unwrap();
}

#[test]
fn a_concept_without_code_is_told_which_folder_its_file_would_be_in() {
    let desk = test_folder::TestFolder::canonical("concept-code-folder");
    let ready = |root: &Path, is_compared| ConceptCodeFolder::Ready {
        root: root.to_string_lossy().into_owned(),
        is_compared,
    };
    let [map, plain, code, other] = ["map", "plain", "code", "other"].map(|name| desk.join(name));
    for (file, text) in [
        ("shop.md", "---\nkind: project\ntitle: Shop\n---\n"),
        (
            "capabilities/new.md",
            "---\nkind: capability\ntitle: New\n---\n",
        ),
    ] {
        let file = map.join(file);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    }
    for folder in [&plain, &code, &other] {
        std::fs::create_dir_all(folder).unwrap();
        granted_vault::grant_source_root(folder);
    }
    test_git_settings::repository(&code, &[]);
    test_git_settings::repository(&other, &[]);
    assert_eq!(code_folder(&map), ConceptCodeFolder::Unconnected);

    connect(&map, &[&code]);
    assert_eq!(code_folder(&map), ready(&code, false), "no Git dates notes");
    test_git_settings::repository(&map, &[]);
    assert_eq!(code_folder(&map), ready(&code, true));
    connect(&map, &[&plain]);
    assert_eq!(code_folder(&map), ready(&plain, false), "no Git dates it");
    connect(&map, &[&desk.join("moved-away")]);
    assert_eq!(code_folder(&map), ConceptCodeFolder::Unread);
    connect(&map, &[&code, &other]);
    assert_eq!(code_folder(&map), ConceptCodeFolder::Unread, "one of two");
    connect(&map, &[&code, &plain]);
    assert_eq!(code_folder(&map), ConceptCodeFolder::Unread, "one of two");
    let hidden = code.join(".aws");
    std::fs::create_dir(&hidden).unwrap();
    connect(&map, &[&hidden]);
    assert_eq!(
        code_folder(&map),
        ConceptCodeFolder::Unread,
        "named by the record, never picked"
    );

    std::fs::remove_dir_all(map.join(".ontology-atlas")).unwrap();
    assert_eq!(
        code_folder(&map),
        ready(&map, true),
        "the repository around"
    );
}

#[test]
fn a_file_git_ignores_or_another_repository_holds_can_never_be_compared() {
    let root = test_folder::TestFolder::canonical("can-be-committed");
    test_git_settings::repository(&root, &[]);
    commit(
        &root,
        1,
        &[(".gitignore", "dist\n"), ("src/[a] 재고.ts", "1\n")],
    );
    for (path, can) in [
        ("src/[a] 재고.ts", true),
        ("src/new.ts", true),
        ("dist/app.js", false),
        ("inner/lib.ts", false),
    ] {
        let file = root.join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, "1\n").unwrap();
        if path.starts_with("inner") {
            test_git_settings::repository(&root.join("inner"), &[]);
            commit(&root.join("inner"), 2, &[("lib.ts", "1\n")]);
        }
        assert_eq!(
            git_calls::code_sources::can_be_committed(&root, path),
            can,
            "{path}"
        );
    }
}
