//! The count at a pinned commit of a repository made here (criterion 4), and how long a count of
//! this repository's working tree and its weeks takes.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Instant;

use granted_vault::GrantedVault;

use workaround_count::WorkaroundFinding;
use workaround_count::attribute::{self, Attribution};

use super::concepts::concepts_of;
use super::{CountCache, count_repository, in_written_code, place_in_commit};
use crate::history::{self, count_commit};

fn this_repository() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(3)
        .expect("the crate sits in src-tauri/crates of the repository")
        .to_path_buf()
}

fn git(root: &Path, args: &[&str]) -> std::process::Output {
    Command::new("git")
        .args(args)
        .current_dir(root)
        .output()
        .expect("git runs")
}

fn git_ok(root: &Path, args: &[&str]) -> String {
    let output = git(root, args);
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).trim().to_string()
}

/// A new repository at `root` that can commit.
fn committing_repository(root: &Path) {
    test_git_settings::repository(root, &[]);
    for (key, value) in [
        ("user.email", "test@example.invalid"),
        ("user.name", "atlas test"),
        ("commit.gpgsign", "false"),
        ("core.autocrlf", "false"),
    ] {
        git_ok(root, &["config", key, value]);
    }
}

/// A component that moves focus a frame later `count` times: the audit's commonest timer shape.
fn deferred_focus(count: usize) -> String {
    let mut text = String::from("export function Panel({ el }: { el: HTMLElement }) {\n");
    for _ in 0..count {
        text.push_str(
            "  useEffect(() => {\n    requestAnimationFrame(() => el.focus());\n  }, [el]);\n",
        );
    }
    text.push_str("}\n");
    text
}

const LIBRARY_CONCEPT: &str = "---\nuid: 0b9b3d52-2f4e-4a4c-9a55-6c1f8f0e4a11\nslug: capabilities/library-workspace\nkind: capability\ntitle: Library workspace\npath: src/views/library/ui/LibraryPage.tsx\n---\n\nThe library.\n";

/// A repository whose first commit, the pinned one, has a library concept covering
/// `src/views/library/`, two deferred focuses there and three in `src/views/change-briefing/`, which
/// no concept covers. The commit after it adds a fourth there and removes the concept, so a count
/// that read the working tree or `HEAD` instead of the pinned commit would differ.
fn pinned_repository() -> (crate::test_folder::TestFolder, String) {
    let folder = crate::test_folder::TestFolder::canonical("workaround-pinned-repo");
    let root = folder.to_path_buf();
    committing_repository(&root);
    let write = |path: &str, text: &str| {
        let file = root.join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    };
    write(
        "docs/ontology/capabilities/library-workspace.md",
        LIBRARY_CONCEPT,
    );
    write("src/views/library/ui/LibraryPage.tsx", &deferred_focus(1));
    write("src/views/library/lib/rows.tsx", &deferred_focus(1));
    write(
        "src/views/change-briefing/ui/Briefing.tsx",
        &deferred_focus(3),
    );
    git_ok(&root, &["add", "-A"]);
    git_ok(&root, &["commit", "-qm", "pinned"]);
    let pinned = git_ok(&root, &["rev-parse", "HEAD"]);
    write(
        "src/views/change-briefing/ui/Briefing.tsx",
        &deferred_focus(4),
    );
    std::fs::remove_file(root.join("docs/ontology/capabilities/library-workspace.md")).unwrap();
    git_ok(&root, &["add", "-A"]);
    git_ok(&root, &["commit", "-qm", "later"]);
    (folder, pinned)
}

/// The concepts as `commit` wrote them, read from its `docs/ontology`. Neither Git nor `tar` is
/// handed a path of the folder: on Windows its canonical spelling (`\\?\D:\…`) is one Git cannot
/// open, and the GNU `tar` of Git's shell reads the colon of `D:` as a remote host.
fn concepts_at(root: &Path, commit: &str) -> (crate::test_folder::TestFolder, Attribution) {
    let folder = crate::test_folder::TestFolder::canonical("workaround-pinned-vault");
    let archived = git(root, &["archive", "--format=tar", commit, "docs/ontology"]);
    assert!(
        archived.status.success(),
        "git archive: {}",
        String::from_utf8_lossy(&archived.stderr)
    );
    std::fs::write(folder.join("vault.tar"), &archived.stdout).unwrap();
    let unpacked = Command::new("tar")
        .args(["-xf", "vault.tar"])
        .current_dir(folder.as_path())
        .output()
        .unwrap();
    assert!(unpacked.status.success(), "tar: {unpacked:?}");
    let concepts = concepts_of(
        &GrantedVault::at(&folder.join("docs/ontology"))
            .open()
            .unwrap(),
    )
    .unwrap();
    assert!(
        !concepts.paths.is_empty(),
        "the pinned commit has concepts with paths"
    );
    (folder, Attribution::new(&concepts.paths))
}

/// Criterion 4, on a repository made here: the library's concept holds the workarounds of
/// `src/views/library/`, and `src/views/change-briefing` ranks off the map with its own timer
/// workarounds, as the pinned commit has them. The audit's 37 there are the classifier's
/// (`crates/workaround-count/tests/classify_audit.rs`).
#[test]
fn pinned_commit_places() {
    let (repository, pinned) = pinned_repository();
    let root = repository.to_path_buf();
    let (_vault, attribution) = concepts_at(&root, &pinned);
    let counted = count_commit(&root, &pinned, &CountCache::default(), &in_written_code).unwrap();
    let places = workaround_count::rank::rank(attribute::places(&counted.findings, &attribution));

    let library = |finding: &&WorkaroundFinding| finding.file.starts_with("src/views/library/");
    for finding in counted.findings.iter().filter(library) {
        assert_eq!(
            attribution.owner(&finding.file).concept_id.as_deref(),
            Some("capabilities/library-workspace"),
            "{}",
            finding.file
        );
    }
    let in_library = counted.findings.iter().filter(library).count();
    let workspace = places
        .iter()
        .find(|place| place.id == "concept:capabilities/library-workspace");
    assert!(
        in_library == 2 && workspace.is_some_and(|place| place.count as usize == in_library),
        "library-workspace holds the {in_library} workarounds of src/views/library/: {workspace:?}"
    );

    let briefing = places
        .iter()
        .find(|place| place.id == "folder:src/views/change-briefing");
    let timers = briefing.map(|place| {
        place
            .shapes
            .iter()
            .filter(|shape| {
                workaround_count::shapes().iter().any(|row| {
                    row.id == shape.shape && row.family == workaround_count::ShapeFamily::Timer
                })
            })
            .map(|shape| shape.count)
            .sum::<u32>()
    });
    assert!(
        briefing.is_some_and(|place| place.concept_id.is_none()) && timers == Some(3),
        "src/views/change-briefing ranks off the map with the pinned commit's 3 timer workarounds: \
         {timers:?} in {briefing:?}; total {}",
        counted.findings.len()
    );
}

/// How many versions [`parse_only`] was handed.
static PARSED: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// A stand-in for the classifier's cost: each file parsed and walked for its declarations by
/// `source-scan`, nothing found.
fn parse_only(path: &str, text: &str) -> Vec<WorkaroundFinding> {
    PARSED.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let language =
        source_scan::extension_of(path).and_then(source_scan::SourceLanguage::of_extension);
    if let Some(language) = language {
        let _ = source_scan::outline_text(language, text);
    }
    Vec::new()
}

#[test]
fn a_file_a_program_generated_holds_no_workaround() {
    let lint_off = "/* eslint-disable */\nexport const a = 1;\n";
    let banner = format!("// @generated by protoc-gen-es\n{lint_off}");
    assert_eq!(in_written_code("web/src/a.ts", lint_off).len(), 1);
    assert!(in_written_code("web/src/types/a_pb.ts", &banner).is_empty());
    assert!(in_written_code("web/src/routes.gen.ts", lint_off).is_empty());
}

#[test]
fn a_place_is_told_without_the_files_a_program_generated() {
    let folder = crate::test_folder::TestFolder::canonical("workaround-generated-in-place");
    let root = folder.to_path_buf();
    committing_repository(&root);
    let rows = root.join("src/views/library/lib");
    std::fs::create_dir_all(&rows).unwrap();
    std::fs::create_dir_all(root.join("docs")).unwrap();
    std::fs::write(rows.join("rows.tsx"), deferred_focus(1)).unwrap();
    std::fs::write(rows.join("rows.gen.tsx"), deferred_focus(2)).unwrap();
    git_ok(&root, &["add", "-A"]);
    git_ok(&root, &["commit", "-qm", "rows"]);
    let commit = git_ok(&root, &["rev-parse", "HEAD"]);
    let none = concepts_of(&GrantedVault::at(&root.join("docs")).open().unwrap()).unwrap();
    let cache = CountCache::default();
    let counted = count_commit(&root, &commit, &cache, &in_written_code).unwrap();
    let written = &counted.findings[0];
    let place = Attribution::new(&[]).owner(&written.file).place_id();
    let place = place_in_commit(
        &root,
        &commit,
        &none,
        &CountCache::default(),
        &place,
        &written.shape,
    );
    assert_eq!(place.unwrap().unwrap().findings, counted.findings);
}

/// How long the person waits: the working tree and 12 weeks of this repository, first with a
/// cold cache and then again, once with the classifier as built and once parsing every file.
#[test]
#[ignore = "measures this repository; cargo nextest run -p ontology-atlas --run-ignored only measure_this_repository --no-capture"]
fn measure_this_repository() {
    let root = this_repository();
    let attribution = Attribution::new(
        &concepts_of(
            &GrantedVault::at(&root.join("docs/ontology"))
                .open()
                .unwrap(),
        )
        .unwrap()
        .paths,
    );
    let today = history::today(&root);
    for (name, classify) in [
        ("classifier", &in_written_code as &super::Classify),
        ("parse every file", &parse_only as &super::Classify),
    ] {
        let cache = CountCache::default();
        for run in ["cold", "warm"] {
            let started = Instant::now();
            let now_at = std::cell::Cell::new(None);
            let report = count_repository(
                &root,
                &attribution,
                &cache,
                super::KeptWeeks::default(),
                classify,
                today,
                &|sent| {
                    if matches!(sent, workaround_count::WorkaroundProgress::Now { .. }) {
                        now_at.set(Some(started.elapsed()));
                    }
                },
            )
            .unwrap();
            eprintln!(
                "{name}, {run}: now after {:?}, all after {:?}; {} files, {} unreadable, {} weeks, total {}, {} parsed so far",
                now_at.get().unwrap_or_default(),
                started.elapsed(),
                report.files_counted,
                report.unreadable,
                report.weeks.len(),
                report.total,
                PARSED.load(std::sync::atomic::Ordering::Relaxed),
            );
        }
    }
}
