//! `validate_vault` reports the coverage against a survey and the gate `finalize_project_meaning`
//! would hold the map to. Both place every ability against every capability and element body;
//! measured together they place once and read each body once, and say what the two apart say.
//!
//! This file holds one test: the count of bodies read is kept per process.

#![expect(
    clippy::disallowed_methods,
    reason = "a test plants the repository and the vault the measure reads"
)]

use std::path::Path;

use build_depth::{
    BuildDepthInput, finalize_gate, measure_against_survey, measure_build_depth, measure_with_gate,
};
use confined_files::{DiskSource, ScanRoots, SourceFiles, VaultRoot};
use repository_survey::{SurveyAsked, SurveyCache, SurveyFiles};
use source_reads::ReadsUnder;
use vault_document::{DocumentCache, LoadedVault, body_reads};

fn write(root: &Path, name: &str, text: &str) {
    let file = root.join(name);
    std::fs::create_dir_all(file.parent().expect("a parent")).expect("folder");
    std::fs::write(file, text).expect("write");
}

#[test]
fn coverage_and_gate_measured_together_read_each_body_once_and_answer_as_apart() {
    let scene = tempfile::tempdir().expect("temp dir");
    let base = scene.path().canonicalize().expect("real");
    let (repository, vault) = (base.join("repo"), base.join("vault"));
    write(
        &repository,
        "package.json",
        r#"{ "name": "shop", "bin": { "shop": "src/cli.ts", "admin": "src/admin.ts" } }"#,
    );
    for name in ["cli", "admin"] {
        write(
            &repository,
            &format!("src/{name}.ts"),
            &format!("export function {name}() {{ return 1; }}\n"),
        );
    }
    for at in 0..6 {
        write(
            &vault,
            &format!("capabilities/c{at}.md"),
            &format!("---\nkind: capability\ntitle: C{at}\npath: src/cli.ts\n---\nRuns `shop`.\n"),
        );
    }
    write(
        &vault,
        "projects/shop.md",
        "---\nkind: project\ntitle: Shop\n---\nA shop.\n",
    );
    let roots = ScanRoots::new(repository.clone(), repository.clone()).expect("roots");
    let root = roots.allow(&repository, "rootPath").expect("allowed");
    let source = DiskSource::new(&root, 1024 * 1024);
    let survey = SurveyCache::default().survey(
        &root,
        &SurveyFiles::new(&source),
        &SurveyAsked {
            label: "repo".to_string(),
            ignore: Vec::new(),
            vault_exclusion: None,
        },
    );
    assert!(
        !survey.collection.units.is_empty(),
        "the gate measures against a survey with units"
    );
    let loaded = LoadedVault::load(
        &VaultRoot::open(&vault).expect("vault root"),
        &DocumentCache::new(),
    )
    .expect("vault");
    let documents = loaded.documents();
    let reads = ReadsUnder::default();

    let before_apart = body_reads();
    let measured_apart = measure_against_survey(documents, &survey, &reads, &source);
    let source_files: &dyn SourceFiles = &source;
    let gate_apart = finalize_gate(
        documents,
        &measure_build_depth(&BuildDepthInput {
            documents,
            survey: Some(&survey),
            reads: Some(&reads),
            source: Some(source_files),
        }),
    );
    let apart = body_reads() - before_apart;

    let before_together = body_reads();
    let (measured, gate) = measure_with_gate(documents, &survey, &reads, &source);
    let together = body_reads() - before_together;

    assert_eq!(measured.coverage, measured_apart.coverage);
    assert_eq!(measured.findings, measured_apart.findings);
    assert_eq!(gate, gate_apart);
    // Apart, the two placements each read the six capability bodies.
    assert!(
        together + 6 <= apart,
        "measured together, {together} bodies were read; apart, {apart}"
    );
}
