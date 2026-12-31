//! The staleness reads against a real repository: how many paths one walk dates, and how much one
//! call reads. The rules over a parsed history are unit tests in `src/path_dating.rs`.

mod support;

use confined_files::ReadBudget;
use hardened_git::{RepoPath, Repository};
use source_scan::{
    DATING_WINDOW_COMMITS, Dating, EvidenceFiles, EvidenceRequest, MAX_DATED_PATHS, WantedPath,
    date_folder, date_paths, read_evidence_pairs, read_path_dates,
};
use support::{Scratch, commit_all, write};

/// Stands in for a working tree with nothing in it, so only the committed side is measured.
struct NothingOnDisk;

impl EvidenceFiles for NothingOnDisk {
    fn refuses(&self, _path: &RepoPath) -> bool {
        false
    }

    fn working_text(&self, _path: &RepoPath, _budget: &mut ReadBudget) -> Option<String> {
        None
    }
}

#[test]
fn one_walk_dates_the_most_paths_it_will_ask_about_however_long_their_names_are() {
    let scratch = Scratch::new("long-names");
    let repo = scratch.repository("repo");
    // A command line holding these would pass 32,767 characters, the Windows limit.
    let names: Vec<String> = (0..=MAX_DATED_PATHS)
        .map(|number| format!("folder-{number:04}/{}-{number:04}.md", "n".repeat(110)))
        .collect();
    for name in &names {
        write(&repo, name, "text\n");
    }
    let commit = commit_all(&repo, "everything");
    assert!(names.iter().map(String::len).sum::<usize>() > 32_767);

    let wanted: Vec<WantedPath> = names
        .iter()
        .map(|name| WantedPath {
            key: name.clone(),
            resolved: RepoPath::new(name).expect("a path"),
            dating: Dating::NewestCommit,
        })
        .collect();
    let dated =
        date_paths(&Repository::at(&repo), None, &wanted, DATING_WINDOW_COMMITS).expect("dated");

    assert_eq!(dated.len(), MAX_DATED_PATHS + 1);
    assert!(
        dated[..MAX_DATED_PATHS].iter().all(|date| date
            .as_ref()
            .is_some_and(|date| date.commit.as_str() == commit)),
        "every path inside the cap is dated"
    );
    assert_eq!(
        dated[MAX_DATED_PATHS], None,
        "the path past the cap is not asked about, though it exists"
    );
}

#[test]
fn a_busy_file_takes_no_room_from_a_quiet_one_far_from_it() {
    let scratch = Scratch::new("quiet-beside-busy");
    let repo = scratch.repository("repo");
    // Enough files between the two that no one walk is asked about both.
    let names: Vec<String> = (0..80)
        .map(|number| format!("src/{number:03}.ts"))
        .collect();
    for name in &names {
        write(&repo, name, name);
    }
    let first = commit_all(&repo, "first");
    let mut newest = first.clone();
    for turn in 0..3 {
        write(&repo, &names[0], &format!("{turn}\n"));
        newest = commit_all(&repo, "busy");
    }
    let wanted: Vec<WantedPath> = names
        .iter()
        .map(|name| WantedPath {
            key: name.clone(),
            resolved: RepoPath::new(name).expect("a path"),
            dating: Dating::NewestCommit,
        })
        .collect();
    let dated = date_paths(&Repository::at(&repo), None, &wanted, 3).expect("dated");
    let commit_of = |place: usize| dated[place].as_ref().map(|by| by.commit.as_str());
    assert_eq!(commit_of(0), Some(newest.as_str()));
    assert_eq!(commit_of(79), Some(first.as_str()));
}

#[test]
fn a_folder_walk_dates_as_the_walk_by_name_does_or_says_its_window_was_too_short() {
    let scratch = Scratch::new("folder-walk");
    let repo = scratch.repository("repo");
    write(&repo, "notes/quiet.md", "quiet\n");
    write(&repo, "notes/busy.md", "one\n");
    commit_all(&repo, "first");
    write(&repo, "notes/busy.md", "two\n");
    commit_all(&repo, "second");
    let wanted: Vec<WantedPath> = ["notes/busy.md", "notes/quiet.md", "notes/none.md"]
        .iter()
        .map(|name| WantedPath {
            key: (*name).to_string(),
            resolved: RepoPath::new(name).expect("a path"),
            dating: Dating::FirstCommitWithPresentBytes,
        })
        .collect();
    let repository = Repository::at(&repo);
    let folder = RepoPath::new("notes").expect("a path");
    let walk = |window| date_folder(&repository, None, &folder, &wanted, window).expect("walked");

    let by_name =
        read_path_dates(&repository, None, &wanted, DATING_WINDOW_COMMITS).expect("dated");
    assert!(by_name[0].date.is_some() && by_name[1].date.is_some() && by_name[2].date.is_none());
    assert_ne!(by_name[0], by_name[1]);
    assert_eq!(walk(3), Some(by_name));
    assert_eq!(walk(1), None, "the quiet file lies past the window");
}

#[test]
fn pairs_stop_being_read_when_the_call_has_read_all_it_is_allowed_to() {
    let scratch = Scratch::new("pair-budget");
    let repo = scratch.repository("repo");
    let size = 900_000;
    let fits = ReadBudget::evidence().left / size;
    let files = fits + 3;
    for number in 0..files {
        // Each file differs from the others, so no two share one blob read.
        write(
            &repo,
            &format!("file-{number:03}.txt"),
            &format!("{number:03}{}\n", "a".repeat(size - 4)),
        );
    }
    let commit = commit_all(&repo, "big files");

    let names: Vec<String> = (0..files)
        .map(|number| format!("file-{number:03}.txt"))
        .collect();
    let requests: Vec<EvidenceRequest<'_>> = names
        .iter()
        .map(|name| EvidenceRequest {
            path: name,
            commit: &commit,
            later_names: &[],
        })
        .collect();
    let readings = read_evidence_pairs(
        &Repository::at(&repo),
        &RepoPath::root(),
        &NothingOnDisk,
        &requests,
    );

    let read: Vec<bool> = readings.iter().map(|pair| pair.before.is_some()).collect();
    assert_eq!(
        read.iter().filter(|read| **read).count(),
        fits,
        "as many as the budget holds"
    );
    assert!(
        read[..fits].iter().all(|read| *read) && read[fits..].iter().all(|read| !read),
        "the earlier requests are the ones read: {read:?}"
    );
}

/// Answers with the name it was asked for, so a test sees which file the working side reads.
struct NamesWhatItIsAsked;

impl EvidenceFiles for NamesWhatItIsAsked {
    fn refuses(&self, _path: &RepoPath) -> bool {
        false
    }

    fn working_text(&self, path: &RepoPath, _budget: &mut ReadBudget) -> Option<String> {
        Some(path.as_str().to_string())
    }
}

#[test]
fn a_package_below_the_top_reads_its_committed_file_by_the_full_name_and_its_working_file_by_the_short_one()
 {
    let scratch = Scratch::new("package-below-the-top");
    let repo = scratch.repository("repo");
    write(&repo, "pkg/a.ts", "export const a = 1;\n");
    let commit = commit_all(&repo, "a package");

    let readings = read_evidence_pairs(
        &Repository::at(&repo),
        &RepoPath::new("pkg").expect("a path"),
        &NamesWhatItIsAsked,
        &[EvidenceRequest {
            path: "a.ts",
            commit: &commit,
            later_names: &[],
        }],
    );

    assert_eq!(readings[0].before.as_deref(), Some("export const a = 1;\n"));
    assert_eq!(readings[0].after.as_deref(), Some("a.ts"));
}

/// Answers with how often it was asked.
struct CountsReads(std::cell::Cell<usize>);

impl EvidenceFiles for CountsReads {
    fn refuses(&self, _path: &RepoPath) -> bool {
        false
    }

    fn working_text(&self, _path: &RepoPath, _budget: &mut ReadBudget) -> Option<String> {
        self.0.set(self.0.get() + 1);
        Some(self.0.get().to_string())
    }
}

#[test]
fn one_read_of_a_working_file_serves_every_pair_that_names_it() {
    let scratch = Scratch::new("one-read");
    let repo = scratch.repository("repo");
    write(&repo, "a.ts", "one\n");
    let commits = ["one\n", "two\n"].map(|text| {
        write(&repo, "b.ts", text);
        commit_all(&repo, "another commit")
    });
    let asked = commits.each_ref().map(|commit| EvidenceRequest {
        path: "a.ts",
        commit,
        later_names: &[],
    });

    let files = CountsReads(std::cell::Cell::new(0));
    let top = RepoPath::new(".").expect("a path");
    let readings = read_evidence_pairs(&Repository::at(&repo), &top, &files, &asked);

    assert!(
        readings
            .iter()
            .all(|pair| pair.after.as_deref() == Some("1"))
    );
}
