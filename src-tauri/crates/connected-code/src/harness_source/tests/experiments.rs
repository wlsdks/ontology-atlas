//! Harness › Experiments' pass over `docs/experiments` on a real disk
//! (`docs/contracts/experiment-records.md`).

use super::*;
use agent_file_scan::experiments::{ExperimentRecords, NotReadReason, Verdict};

fn declared(date: &str, body: &str) -> String {
    format!("---\ntitle: T\ndoc_type: experiment\ndate: {date}\n---\n\n{body}\n")
}

fn root_of(f: &Fixture) -> PathBuf {
    authorized_source_root(&f.vault_arg(), "project").unwrap()
}

fn files(answer: &ExperimentRecords) -> Vec<&str> {
    answer.records.iter().map(|r| r.file.as_str()).collect()
}

/// Criterion 2: the contract's fixture folder, read from disk.
#[cfg(unix)]
#[test]
fn reads_the_contract_fixture_folder() {
    let f = Fixture::new();
    let _scope = f.grant();
    let fixture =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tests/fixtures/experiment-records");
    for entry in fs::read_dir(fixture).unwrap() {
        let entry = entry.unwrap();
        let name = entry.file_name().into_string().unwrap();
        f.put(
            &format!("docs/experiments/{name}"),
            fs::read(entry.path()).unwrap(),
        );
    }
    let answer = read_experiment_records(&root_of(&f)).unwrap();
    assert_eq!(answer.records.len(), 6, "{:?}", files(&answer));
    let reasons: Vec<NotReadReason> = answer.not_read.iter().map(|n| n.reason).collect();
    assert_eq!(
        reasons,
        [
            NotReadReason::NoDate,
            NotReadReason::Unparsed,
            NotReadReason::NewerFormat
        ]
    );
    let reply = serde_json::to_string(&answer).unwrap();
    for absent in [
        "PLANTED",
        "an-index",
        "no-info-block",
        "README",
        "plain-note",
    ] {
        assert!(!reply.contains(absent), "{absent}: {reply}");
    }
    let unknown = answer
        .records
        .iter()
        .find(|r| r.file == "2026-01-01-unknown-verdict.md")
        .unwrap();
    assert_eq!(
        unknown.verdict,
        Verdict::Unknown {
            value: "promising".into()
        }
    );
    let marked: Vec<&str> = answer
        .records
        .iter()
        .flat_map(|r| r.metrics.iter())
        .filter(|m| !m.number)
        .map(|m| m.name.as_str())
        .collect();
    assert_eq!(marked, ["samples"]);
}

/// Criterion 3: links out of the root, to a file Atlas does not read, a subfolder and a file too
/// large to read. No planted text comes back, and the large one is named.
#[cfg(unix)]
#[test]
fn no_link_subfolder_or_large_file_gives_its_text() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put(".env.local", declared("2026-01-01", SECRET));
    link(
        "../../.env.local",
        &f.repo.join("docs/experiments/2026-01-01-env.md"),
    );
    f.put(
        "notes/plain.md",
        declared("2026-01-02", "PLANTED-NOT-ALLOWED"),
    );
    link(
        "../../notes/plain.md",
        &f.repo.join("docs/experiments/2026-01-02-note.md"),
    );
    f.put(
        "docs/experiments/sub/2026-01-03-sub.md",
        declared("2026-01-03", "PLANTED-SUB"),
    );
    let mut large = declared("2026-01-04", "PLANTED-LARGE").into_bytes();
    large.resize(50 * 1024 * 1024, b'a');
    f.put("docs/experiments/2026-01-04-large.md", large);
    f.put(
        "docs/experiments/2026-01-05-fine.md",
        declared("2026-01-05", "fine"),
    );

    let root = root_of(&f);
    let answer = read_experiment_records(&root).unwrap();
    assert_eq!(files(&answer), ["2026-01-05-fine.md"]);
    assert_eq!(answer.not_read.len(), 1);
    assert_eq!(answer.not_read[0].file, "2026-01-04-large.md");
    assert_eq!(answer.not_read[0].reason, NotReadReason::TooLarge);
    let reply = serde_json::to_string(&answer).unwrap();
    for planted in [SECRET, "PLANTED", "env.md", "note.md", "sub.md"] {
        assert!(!reply.contains(planted), "{planted}: {reply}");
    }

    for file in [
        "2026-01-01-env.md",
        "2026-01-02-note.md",
        "2026-01-04-large.md",
    ] {
        assert!(read_experiment_text(&root, file).is_err(), "{file}");
    }
    for file in [
        "sub/2026-01-03-sub.md",
        "../../.env.local",
        "README.md",
        "x.txt",
    ] {
        assert_eq!(
            read_experiment_text(&root, file).unwrap_err(),
            "harness-path-invalid",
            "{file}"
        );
    }
    let fine = read_experiment_text(&root, "2026-01-05-fine.md").unwrap();
    assert!(fine.text.contains("fine"));
}

/// Criterion 3: `docs/experiments`, or `docs`, as a link to a folder outside the repository.
#[cfg(unix)]
#[test]
fn a_linked_folder_is_no_experiments_folder() {
    for linked in ["docs/experiments", "docs"] {
        let f = Fixture::new();
        let _scope = f.grant();
        let outside = f.base.join("outside/elsewhere");
        let folder = if linked == "docs" {
            outside.join("experiments")
        } else {
            outside.clone()
        };
        fs::create_dir_all(&folder).unwrap();
        fs::write(
            folder.join("2026-01-01-outside.md"),
            declared("2026-01-01", "PLANTED-OUTSIDE"),
        )
        .unwrap();
        link(&outside, &f.repo.join(linked));
        let root = root_of(&f);
        assert_eq!(
            read_experiment_records(&root).unwrap(),
            ExperimentRecords::default(),
            "{linked}"
        );
        assert!(read_experiment_text(&root, "2026-01-01-outside.md").is_err());
    }
}

#[cfg(unix)]
#[test]
fn no_folder_is_an_empty_answer_and_an_unreadable_one_fails() {
    use std::os::unix::fs::PermissionsExt;

    let f = Fixture::new();
    let _scope = f.grant();
    let root = root_of(&f);
    assert_eq!(
        read_experiment_records(&root).unwrap(),
        ExperimentRecords::default()
    );
    f.put(
        "docs/experiments/2026-01-01-a.md",
        declared("2026-01-01", "a"),
    );
    let folder = f.repo.join("docs/experiments");
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o000)).unwrap();
    let failed = read_experiment_records(&root);
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(failed.unwrap_err().starts_with("harness-read-failed"));
    assert_eq!(
        files(&read_experiment_records(&root).unwrap()),
        ["2026-01-01-a.md"]
    );
}

/// Criterion 5: this repository's own posts. The expected sets come from the files, so a new post
/// does not break it; the floors stop an empty or wrong folder passing as empty equals empty.
#[cfg(unix)]
#[test]
fn reads_this_repositorys_experiment_posts() {
    let root = confined_files::verbatim::canonicalize(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.."),
    )
    .unwrap();
    let folder = root.join("docs/experiments");
    let mut posts = Vec::new();
    let mut followed = Vec::new();
    for entry in fs::read_dir(&folder).unwrap() {
        let name = entry.unwrap().file_name().into_string().unwrap();
        let dated = name.len() > 11
            && name.ends_with(".md")
            && name.as_bytes()[10] == b'-'
            && agent_file_scan::experiments::is_candidate_name(&name);
        if !dated {
            continue;
        }
        let text = fs::read_to_string(folder.join(&name)).unwrap();
        if text
            .lines()
            .any(|line| line.trim_start().starts_with("Follow-up ("))
        {
            followed.push(name.clone());
        }
        posts.push(name);
    }
    posts.sort();
    followed.sort();
    assert!(posts.len() >= 9, "{posts:?}");
    assert!(followed.len() >= 3, "{followed:?}");

    let answer = read_experiment_records(&root).unwrap();
    assert!(answer.not_read.is_empty(), "{:?}", answer.not_read);
    assert_eq!(answer.more_not_read, 0);
    let mut read: Vec<String> = answer.records.iter().map(|r| r.file.clone()).collect();
    read.sort();
    assert_eq!(read, posts);
    let mut marked: Vec<String> = answer
        .records
        .iter()
        .filter(|r| r.followed_up.is_some())
        .map(|r| r.file.clone())
        .collect();
    marked.sort();
    assert_eq!(marked, followed);
}

/// The general harness read sends no experiment file's text, declared or not, by its own path or
/// through a rule file linked to it: only the Experiments read, which checks the declaration, does.
#[test]
fn the_general_read_refuses_every_experiment_file() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put(
        "docs/experiments/2026-01-01-note.md",
        "PLANTED-UNDECLARED\n",
    );
    f.put(
        "docs/experiments/2026-01-02-record.md",
        declared("2026-01-02", "Body."),
    );
    link(
        f.repo.join("docs/experiments/2026-01-01-note.md"),
        &f.repo.join(".claude/rules/note.md"),
    );
    let root = root_of(&f);
    for path in [
        "docs/experiments/2026-01-01-note.md",
        "docs/experiments/2026-01-02-record.md",
        ".claude/rules/note.md",
    ] {
        let refused = read_text(&root, path).err();
        assert!(refused.is_some(), "{path} was read");
        assert!(!format!("{refused:?}").contains("PLANTED"), "{path}");
    }
    assert!(read_experiment_text(&root, "2026-01-02-record.md").is_ok());
}

/// Criterion 7: the pass reads and never writes.
#[test]
fn the_experiments_pass_never_writes_anything() {
    let sources = [
        include_str!("../experiments.rs"),
        include_str!("../../../../agent-file-scan/src/experiments/mod.rs"),
        include_str!("../../../../agent-file-scan/src/experiments/record.rs"),
    ];
    for source in sources {
        let body = source.split("#[cfg(test)]").next().unwrap();
        for writer in [
            "fs::write",
            "create_dir",
            "OpenOptions",
            "File::create",
            "remove_file",
            "rename(",
            "set_permissions",
        ] {
            assert!(
                !body.contains(writer),
                "Experiments must not write: {writer}"
            );
        }
    }
}
