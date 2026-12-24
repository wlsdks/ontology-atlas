//! Criterion 8 on a repository made here: each week of the strip equals the classifier run on that
//! week's last first-parent commit, read straight from Git.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use time::{Date, Month};
use workaround_count::attribute::{Attribution, ConceptPath};
use workaround_count::{ReportStatus, WorkaroundFinding, WorkaroundProgress, WorkaroundReport};

use super::{WEEKS, day_text, week_snapshots};
use crate::workarounds::count::git::LineCommit;
use crate::workarounds::count::kept_weeks::{self, KeptWeeks};
use crate::workarounds::count::{CountCache, count_repository, is_counted};

/// One workaround per line that says so: the real classifier's rules are not this test's subject.
fn marked(path: &str, text: &str) -> Vec<WorkaroundFinding> {
    text.lines()
        .enumerate()
        .filter(|(_, line)| line.contains("WORKAROUND"))
        .map(|(index, line)| WorkaroundFinding {
            shape: "focusLater".to_string(),
            file: path.to_string(),
            line: u32::try_from(index + 1).unwrap(),
            text: line.trim().to_string(),
            rule: None,
        })
        .collect()
}

fn marks(count: usize) -> String {
    (0..count)
        .map(|index| format!("requestAnimationFrame(() => el.focus()); // WORKAROUND {index}\n"))
        .collect()
}

fn day(year: i32, month: Month, day: u8) -> Date {
    Date::from_calendar_date(year, month, day).unwrap()
}

struct Repository {
    _folder: crate::test_folder::TestFolder,
    root: PathBuf,
}

impl Repository {
    fn new() -> Self {
        let folder = crate::test_folder::TestFolder::canonical("workaround-weeks");
        let root = folder.to_path_buf();
        let repository = Self {
            _folder: folder,
            root,
        };
        repository.git(&["init", "-q", "-b", "main"], None);
        repository.git(&["config", "user.email", "test@example.invalid"], None);
        repository.git(&["config", "user.name", "atlas test"], None);
        repository.git(&["config", "commit.gpgsign", "false"], None);
        // A checkout writes each file as committed: with Windows's `core.autocrlf` a branch switch
        // or merge would leave CR LF texts on the disk, versions the count has not seen.
        repository.git(&["config", "core.autocrlf", "false"], None);
        repository
    }

    /// Noon UTC, the same day on every clock from UTC-11 to UTC+11.
    fn git(&self, args: &[&str], on: Option<&str>) -> String {
        let mut command = Command::new("git");
        command.args(args).current_dir(&self.root);
        if let Some(on) = on {
            let date = format!("{on}T12:00:00+0000");
            command
                .env("GIT_AUTHOR_DATE", &date)
                .env("GIT_COMMITTER_DATE", &date);
        }
        let output = command.output().unwrap();
        assert!(
            output.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }

    fn write(&self, path: &str, text: &str) {
        let file = self.root.join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    }

    fn commit(&self, on: &str, files: &[(&str, &str)]) -> String {
        for (path, text) in files {
            self.write(path, text);
            self.git(&["add", "--", path], None);
        }
        self.git(&["commit", "-qm", on], Some(on));
        self.git(&["rev-parse", "HEAD"], None)
    }

    /// The classifier run on every counted file of `commit`, read with `git show`.
    fn classified_at(&self, commit: &str) -> usize {
        self.git(&["ls-tree", "-r", "--name-only", commit], None)
            .lines()
            .filter(|path| is_counted(path))
            .map(|path| {
                marked(
                    path,
                    &self.git(&["show", &format!("{commit}:{path}")], None),
                )
                .len()
            })
            .sum()
    }
}

/// `main` with a side branch merged into it, over ten weeks before Wednesday 2026-12-16:
///
/// - 2026-10-05 `src/a.ts` with 1
/// - 2026-11-04 `src/b.ts` with 2
/// - 2026-11-18 `src/a.ts` to 3
/// - 2026-11-21 on `side`: `src/views/change-briefing/c.ts` with 5
/// - 2026-11-24 `side` merged
/// - 2026-12-15 `src/views/library/x.ts` with 1
struct Made {
    repository: Repository,
    first: String,
    before_merge: String,
    merge: String,
    last: String,
}

fn made() -> Made {
    let repository = Repository::new();
    let first = repository.commit("2026-10-05", &[("src/a.ts", &marks(1))]);
    repository.commit("2026-11-04", &[("src/b.ts", &marks(2))]);
    repository.git(&["branch", "side"], None);
    let before_merge = repository.commit("2026-11-18", &[("src/a.ts", &marks(3))]);
    repository.git(&["checkout", "-q", "side"], None);
    repository.commit(
        "2026-11-21",
        &[("src/views/change-briefing/c.ts", &marks(5))],
    );
    repository.git(&["checkout", "-q", "main"], None);
    repository.git(
        &["merge", "-q", "--no-ff", "-m", "merge side", "side"],
        Some("2026-11-24"),
    );
    let merge = repository.git(&["rev-parse", "HEAD"], None);
    let last = repository.commit("2026-12-15", &[("src/views/library/x.ts", &marks(1))]);
    Made {
        repository,
        first,
        before_merge,
        merge,
        last,
    }
}

fn library() -> Attribution {
    Attribution::new(&[ConceptPath {
        concept_id: "capabilities/library-workspace".to_string(),
        path: "src/views/library/ui/LibraryPage.tsx".to_string(),
    }])
}

fn wednesday() -> Date {
    day(2026, Month::December, 16)
}

#[test]
fn each_week_is_the_classifier_on_that_weeks_last_first_parent_commit() {
    let Made {
        repository,
        first,
        before_merge,
        merge,
        last,
    } = made();
    let sent = Mutex::new(Vec::new());
    let report = count_repository(
        &repository.root,
        &library(),
        &CountCache::default(),
        KeptWeeks::default(),
        &marked,
        wednesday(),
        &|progress| sent.lock().unwrap().push(progress),
    )
    .unwrap();

    // Ten weeks back reaches the first commit's Monday; the week before it has no commit.
    assert_eq!(report.weeks.len(), 11);
    assert_eq!(report.history_start.as_deref(), Some("2026-10-05"));
    assert_eq!(report.weeks[0].week_start, "2026-10-05");
    assert_eq!(report.weeks[10].week_start, "2026-12-14");
    for week in &report.weeks {
        assert_eq!(
            usize::try_from(week.total).unwrap(),
            repository.classified_at(&week.commit),
            "week of {}",
            week.week_start
        );
        assert_eq!(week.by_place.values().sum::<u32>(), week.total);
    }
    let commit_of = |start: &str| {
        let week = report.weeks.iter().find(|week| week.week_start == start);
        week.unwrap().commit.clone()
    };
    assert_eq!(commit_of("2026-10-05"), first);
    assert_eq!(commit_of("2026-10-26"), first);
    // The side branch's Saturday commit is not on the first-parent line: the week ends at
    // Wednesday's commit, without the five the side added.
    assert_eq!(commit_of("2026-11-16"), before_merge);
    assert_eq!(
        report
            .weeks
            .iter()
            .find(|week| week.commit == before_merge)
            .unwrap()
            .total,
        5
    );
    assert_eq!(commit_of("2026-11-23"), merge);
    assert_eq!(commit_of("2026-12-07"), merge);
    assert_eq!(commit_of("2026-12-14"), last);
    assert_eq!(
        report.weeks[10].by_place["concept:capabilities/library-workspace"],
        1
    );
    assert_eq!(
        report.weeks[10].by_place["folder:src/views/change-briefing"],
        5
    );

    // The page hears the working tree first, then each week, newest first, numbered from 1.
    let sent = sent.into_inner().unwrap();
    assert_eq!(sent.len(), 12);
    let WorkaroundProgress::Now { report: now } = &sent[0] else {
        panic!("the working tree comes first");
    };
    assert_eq!(now.weeks.len(), 0);
    for (index, progress) in sent.iter().skip(1).enumerate() {
        let WorkaroundProgress::Week {
            index: sent_index,
            week,
        } = progress
        else {
            panic!("weeks follow");
        };
        assert_eq!(usize::from(*sent_index), index + 1);
        assert_eq!(week, &report.weeks[10 - index]);
    }
}

#[test]
fn the_count_now_is_the_working_tree_and_places_compare_with_eight_weeks_ago() {
    let Made { repository, .. } = made();
    // Untracked and not ignored counts; ignored, hidden and deleted files do not.
    repository.write("src/new.ts", &marks(1));
    repository.write(".gitignore", "ignored/\n");
    repository.write("ignored/z.ts", &marks(4));
    repository.write(".hidden/h.ts", &marks(4));
    repository.write("notes.md", "WORKAROUND in prose\n");
    std::fs::remove_file(repository.root.join("src/b.ts")).unwrap();
    repository.write("src/views/library/x.ts", &marks(2));

    let report = count_repository(
        &repository.root,
        &library(),
        &CountCache::default(),
        KeptWeeks::default(),
        &marked,
        wednesday(),
        &|_| {},
    )
    .unwrap();
    assert_eq!(report.status, ReportStatus::Ready);
    // a 3, c 5, library x 2, new 1.
    assert_eq!(report.total, 11);
    assert_eq!(report.files_counted, 4);
    assert_eq!(report.unreadable, 0);
    assert_eq!(report.off_map_total, 9);
    assert_eq!(report.head, repository.git(&["rev-parse", "HEAD"], None));
    let ranked: Vec<(&str, u32, Option<u8>, Option<u32>)> = report
        .places
        .iter()
        .map(|place| {
            (
                place.id.as_str(),
                place.count,
                place.rank,
                place.count_eight_weeks_ago,
            )
        })
        .collect();
    // Eight weeks before 2026-12-14 is the week of 2026-10-19, whose commit holds `src/a.ts`'s one.
    assert_eq!(
        ranked,
        [
            ("folder:src/views/change-briefing", 5, Some(1), Some(0)),
            ("folder:src", 4, Some(2), Some(1)),
            (
                "concept:capabilities/library-workspace",
                2,
                Some(3),
                Some(0)
            ),
        ]
    );
}

#[test]
fn a_recount_and_each_week_classify_only_versions_not_seen_before() {
    static CALLS: AtomicUsize = AtomicUsize::new(0);

    let Made { repository, .. } = made();
    // The classifier is a `'static` function, as the real one is; only this test reads the count.
    let counting = |path: &str, text: &str| {
        CALLS.fetch_add(1, Ordering::SeqCst);
        marked(path, text)
    };
    let cache = CountCache::default();
    let count = || {
        count_repository(
            &repository.root,
            &library(),
            &cache,
            KeptWeeks::default(),
            &counting,
            wednesday(),
            &|_| {},
        )
        .unwrap()
    };
    let first = count();
    // Versions: a.ts twice, b.ts, c.ts, x.ts.
    assert_eq!(CALLS.load(Ordering::SeqCst), 5);
    let second = count();
    assert_eq!(CALLS.load(Ordering::SeqCst), 5);
    assert_eq!(first, second);
}

/// The state a file's text was read in stands for the text, so a write must always move it.
#[cfg(unix)]
#[test]
fn a_second_count_reads_only_the_files_written_since() {
    use crate::workarounds::count::source_disk;
    use confined_files::SourceFiles;

    let repository = Repository::new();
    let folder = &repository.root;
    repository.write("src/a.ts", &marks(1));
    repository.write("src/b.ts", &marks(2));
    let cache = CountCache::default();
    let total = || {
        let count = count_repository(
            folder,
            &library(),
            &cache,
            KeptWeeks::default(),
            &marked,
            wednesday(),
            &|_| {},
        );
        count.unwrap().total
    };
    let is_known = |path: &str| {
        let disk = source_disk(folder).unwrap();
        disk.stamp(Path::new(path))
            .and_then(|now| cache.findings_on_disk(folder, path, now))
            .is_some()
    };
    assert_eq!(total(), 3);
    assert!(
        !is_known("src/a.ts"),
        "a file just written may change again unseen"
    );
    std::thread::sleep(std::time::Duration::from_millis(2_100));
    assert_eq!(total(), 3);
    assert!(is_known("src/a.ts") && is_known("src/b.ts"));

    // The same length and the old modification time: only the change time tells.
    let file = folder.join("src/a.ts");
    let modified = std::fs::metadata(&file).unwrap().modified().unwrap();
    let hidden = marks(1).replace("WORKAROUND", "workaround");
    std::fs::write(&file, hidden).unwrap();
    let written = std::fs::File::options().write(true).open(&file).unwrap();
    written.set_modified(modified).unwrap();
    assert!(!is_known("src/a.ts") && is_known("src/b.ts"));
    assert_eq!(total(), 2);

    // The same files, now reached through a link that leaves the repository.
    let outside = Repository::new();
    std::fs::rename(folder.join("src"), outside.root.join("src")).unwrap();
    std::os::unix::fs::symlink(outside.root.join("src"), folder.join("src")).unwrap();
    assert!(!is_known("src/b.ts"));
}

#[test]
fn a_folder_without_typescript_or_commits_says_so() {
    let repository = Repository::new();
    let none = |root: &Path| {
        count_repository(
            root,
            &library(),
            &CountCache::default(),
            KeptWeeks::default(),
            &marked,
            wednesday(),
            &|_| {},
        )
        .unwrap()
    };
    repository.write("src/a.ts", &marks(2));
    let uncommitted = none(&repository.root);
    assert_eq!(uncommitted.status, ReportStatus::Ready);
    assert_eq!(uncommitted.total, 2);
    assert_eq!(uncommitted.head, "");
    assert!(uncommitted.weeks.is_empty());
    assert_eq!(uncommitted.history_start, None);
    std::fs::remove_file(repository.root.join("src/a.ts")).unwrap();
    repository.commit("2026-12-15", &[("README.md", "words\n")]);
    assert_eq!(none(&repository.root).status, ReportStatus::NoLanguage);
}

/// A start of the app over `repository`, its weeks kept in `cache`: the report, and how many texts
/// were read.
fn count_after_a_start(repository: &Path, cache: &Path) -> (WorkaroundReport, usize) {
    let read = Arc::new(AtomicUsize::new(0));
    let so_far = Arc::clone(&read);
    let counting = move |path: &str, text: &str| {
        so_far.fetch_add(1, Ordering::SeqCst);
        marked(path, text)
    };
    let report = count_repository(
        repository,
        &library(),
        &CountCache::default(),
        KeptWeeks::of_folder(cache, repository),
        &counting,
        wednesday(),
        &|_| {},
    )
    .unwrap();
    (report, read.load(Ordering::SeqCst))
}

fn kept_files(cache: &Path) -> Vec<PathBuf> {
    let folder = std::fs::read_dir(cache.join("workaround-weeks/1"));
    let files = folder.into_iter().flatten().flatten();
    files.map(|entry| entry.path()).collect()
}

#[test]
fn the_weeks_outlive_the_app_and_only_the_files_on_the_disk_are_read_again() {
    let Made { repository, .. } = made();
    let cache = crate::test_folder::TestFolder::new("workaround-weeks-kept");
    let (first, read_first) = count_after_a_start(&repository.root, &cache);
    let (second, read_second) = count_after_a_start(&repository.root, &cache);
    assert_eq!(first, second);
    let on_the_disk = usize::try_from(first.files_counted).unwrap();
    assert!(read_first > on_the_disk, "the weeks add no version");
    assert_eq!(read_second, on_the_disk);

    let [file] = &kept_files(&cache)[..] else {
        panic!("one folder keeps one file");
    };
    let text = std::fs::read_to_string(file).unwrap();
    let by_another_build = text.replace(env!("CARGO_PKG_VERSION"), "0.0.0");
    assert_ne!(by_another_build, text);
    for unusable in ["{ damaged", &by_another_build] {
        std::fs::write(file, unusable).unwrap();
        let again = count_after_a_start(&repository.root, &cache);
        assert_eq!(again, (first.clone(), read_first));
    }
}

#[test]
fn a_week_that_lacks_a_file_is_counted_again() {
    let Made { repository, .. } = made();
    let cache = crate::test_folder::TestFolder::new("workaround-weeks-partial");
    let (whole, _) = count_after_a_start(&repository.root, &cache);
    std::fs::remove_dir_all(cache.join("workaround-weeks")).unwrap();

    let blob = repository.git(
        &["rev-parse", &format!("{}:src/a.ts", whole.weeks[0].commit)],
        None,
    );
    let (folder, name) = blob.trim().split_at(2);
    let object = repository.root.join(".git/objects").join(folder).join(name);
    let aside = object.with_extension("aside");
    std::fs::rename(&object, &aside).unwrap();
    let (partial, _) = count_after_a_start(&repository.root, &cache);
    assert_ne!(partial.weeks, whole.weeks);
    std::fs::rename(&aside, &object).unwrap();
    assert_eq!(count_after_a_start(&repository.root, &cache).0, whole);
}

#[test]
fn a_folder_taken_off_the_list_leaves_no_weeks_of_any_build() {
    let Made { repository, .. } = made();
    let other = made().repository;
    let cache = crate::test_folder::TestFolder::new("workaround-weeks-forgotten");
    count_after_a_start(&repository.root, &cache);
    let file = kept_files(&cache).remove(0);
    let newer = cache
        .join("workaround-weeks/2")
        .join(file.file_name().unwrap());
    std::fs::create_dir_all(newer.parent().unwrap()).unwrap();
    std::fs::write(&newer, "{}").unwrap();
    count_after_a_start(&other.root, &cache);

    let place = crate::verbatim::canonicalize(&repository.root).unwrap();
    kept_weeks::forget(&cache, &place);
    assert!(!file.exists() && !newer.exists());
    assert_eq!(
        kept_files(&cache).len(),
        1,
        "the other folder keeps its weeks"
    );
}

#[test]
fn a_newer_workaround_weeks_file_is_kept_as_it_is() {
    let Made { repository, .. } = made();
    let cache = crate::test_folder::TestFolder::new("workaround-weeks-newer");
    count_after_a_start(&repository.root, &cache);
    let file = kept_files(&cache).remove(0);
    let newer = cache
        .join("workaround-weeks/2")
        .join(file.file_name().unwrap());
    std::fs::create_dir_all(newer.parent().unwrap()).unwrap();
    std::fs::write(&newer, r#"{"format":2}"#).unwrap();
    std::fs::remove_file(&file).unwrap();

    count_after_a_start(&repository.root, &cache);
    assert_eq!(std::fs::read_to_string(&newer).unwrap(), r#"{"format":2}"#);
    assert!(file.exists());
}

#[test]
fn weeks_start_on_monday_and_take_the_newest_commit_before_the_next() {
    let line: Vec<LineCommit> = [
        ("f", "2026-12-14"),
        ("e", "2026-12-13"),
        ("d", "2026-12-08"),
        // Out of order on the line, as a rebased commit can be: the line's order decides.
        ("c", "2026-12-09"),
        ("b", "2026-11-23"),
        ("a", "2026-11-20"),
    ]
    .iter()
    .map(|(id, local_day)| LineCommit {
        id: (*id).to_string(),
        local_day: (*local_day).to_string(),
    })
    .collect();
    let snapshots = week_snapshots(&line, day(2026, Month::December, 20));
    let weeks: Vec<(String, &str)> = snapshots
        .iter()
        .map(|week| (day_text(week.start), week.commit.as_str()))
        .collect();
    assert_eq!(
        weeks,
        [
            ("2026-12-14".to_string(), "f"),
            ("2026-12-07".to_string(), "e"),
            ("2026-11-30".to_string(), "b"),
            ("2026-11-23".to_string(), "b"),
            ("2026-11-16".to_string(), "a"),
        ]
    );
    // A Monday is its own week's start.
    let monday = week_snapshots(&line, day(2026, Month::December, 14));
    assert_eq!(day_text(monday[0].start), "2026-12-14");
    let long: Vec<LineCommit> = vec![LineCommit {
        id: "old".to_string(),
        local_day: "2020-01-01".to_string(),
    }];
    assert_eq!(
        week_snapshots(&long, day(2026, Month::December, 20)).len(),
        WEEKS
    );
}

#[test]
fn today_is_the_local_day_git_tells() {
    let repository = Repository::new();
    let (seconds, offset) = crate::workarounds::count::git::local_now(&repository.root).unwrap();
    assert!(offset.abs() <= 14 * 3600, "{offset}");
    let now = time::OffsetDateTime::now_utc().unix_timestamp();
    assert!((now - seconds).abs() < 60, "{seconds} against {now}");
    let today = super::today(&repository.root);
    let utc = time::OffsetDateTime::now_utc().date();
    assert!((today - utc).whole_days().abs() <= 1);
}
