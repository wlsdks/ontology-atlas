//! `analyze_repo_structure` over a throwaway repository, driven over standard input and output:
//! the breadth map lists the product units, the entry points and the ignored-folder rule, a tree
//! made to hang or to leak does neither, and the parts of the tool this build does not answer are
//! refused by name. The script server's answers for the same shapes are compared by the
//! differential harness (family `survey`).

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    reason = "these tests start git and the program, plant the files a repository holds, and read answers by key"
)]

mod support;

use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;
use support::{call, run_to_end};

fn git(folder: &Path, args: &[&str]) {
    let output = Command::new("git")
        .args([
            "-c",
            "user.name=test",
            "-c",
            "user.email=test@example.invalid",
        ])
        .args(["-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(folder)
        .output()
        .expect("git runs");
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

fn write(root: &Path, name: &str, text: &str) {
    let file = root.join(name);
    std::fs::create_dir_all(file.parent().expect("a parent")).expect("folder");
    std::fs::write(file, text).expect("write");
}

/// The real path as the server prints it. On Windows `canonicalize` returns a verbatim `\\?\`
/// path (std::fs::canonicalize documentation), and the server prints it without the prefix.
fn real_path(path: &Path) -> PathBuf {
    let real = path.canonicalize().expect("real path");
    PathBuf::from(real.to_string_lossy().trim_start_matches(r"\\?\"))
}

fn survey(repository: &Path, arguments: &str) -> Value {
    let vault = repository.join("ontology");
    let run = run_to_end(
        &[("OATLAS_VAULT", &vault.to_string_lossy())],
        call(1, "analyze_repo_structure", arguments).as_bytes(),
    );
    let answer: Value = serde_json::from_str(run.lines.first().expect("an answer")).expect("json");
    answer["result"].clone()
}

fn text_of(result: &Value) -> String {
    result["content"][0]["text"]
        .as_str()
        .expect("a text answer")
        .to_string()
}

fn repository() -> (tempfile::TempDir, PathBuf) {
    let scene = tempfile::tempdir().expect("temp dir");
    let root = real_path(scene.path());
    git(&root, &["init", "-q", "-b", "main"]);
    write(&root, "ontology/README.md", "# Vault\n");
    write(&root, ".gitignore", "cache-out/\n");
    write(&root, "cache-out/built.ts", "export const built = 1;\n");
    write(
        &root,
        "package.json",
        "{ \"name\": \"shop\", \"bin\": { \"shop\": \"src/cli.ts\" } }\n",
    );
    write(
        &root,
        "src/cli.ts",
        "export function run(): void {}\nexport function stop(): void {}\n",
    );
    write(&root, "src/order/place.ts", "export class Place {}\n");
    write(&root, "src/order/place.test.ts", "export const t = 1;\n");
    (scene, root)
}

#[test]
fn the_map_lists_units_and_entry_points_and_leaves_out_tests_and_ignored_folders() {
    let (_scene, root) = repository();
    let text = text_of(&survey(&root, "{}"));
    assert!(
        text.starts_with("Breadth map of "),
        "the map opens with its size: {text}"
    );
    assert!(text.contains("(left out: test 1 files 1 lines)"), "{text}");
    assert!(
        text.contains("\nsrc | 1 | 2 | cli.ts (2) | run, stop | 0 | -\n"),
        "{text}"
    );
    assert!(
        text.contains("\nsrc/order | 1 | 1 | place.ts (1) | Place | 0 | -\n"),
        "{text}"
    );
    assert!(text.contains("\ncommand src/cli.ts shop\n"), "{text}");
    assert!(
        !text.contains("cache-out"),
        "a folder Git ignores is not counted: {text}"
    );
}

#[test]
fn a_retired_part_is_refused_with_what_replaced_it_and_a_null_is_no_part() {
    let (_scene, root) = repository();
    for (arguments, words) in [
        (
            r#"{"view":"analysis"}"#,
            "view \"analysis\", proposal and qualification are retired",
        ),
        (
            r#"{"view":"nonsense"}"#,
            "are retired: the structural analysis",
        ),
        (
            r#"{"proposal":{"concepts":[]}}"#,
            "write what you found with add_concepts and add_relations",
        ),
        (
            r#"{"qualification":{"contract":"constructionQualification:v2"}}"#,
            "read the code with sourceReads",
        ),
        (
            r#"{"maxDepth":99}"#,
            "maxDepth is retired: the survey never used it.",
        ),
        (
            r#"{"sourceOnly":true}"#,
            "sourceOnly requires sourceReads with 1\u{2013}16 exact selectors.",
        ),
    ] {
        let result = survey(&root, arguments);
        assert_eq!(result["isError"], true, "{arguments}");
        assert!(text_of(&result).contains(words), "{arguments}: {result}");
    }
    let nothing = survey(&root, r#"{"proposal":null,"view":null}"#);
    assert_ne!(nothing["isError"], true, "a null is no part: {nothing}");
}

#[test]
fn source_reads_answer_an_outline_and_a_symbol_as_text_and_refuse_a_credential_file_by_name() {
    let (_scene, root) = repository();
    let result = survey(
        &root,
        r#"{"sourceReads":[{"path":"src/cli.ts","mode":"outline"},{"path":"src/cli.ts","symbol":"run"},{"path":".env","mode":"outline"}]}"#,
    );
    assert_ne!(result["isError"], true, "{result}");
    let text = text_of(&result);
    assert!(text.contains("== outline src/cli.ts (typescript"), "{text}");
    assert!(text.contains("== read src/cli.ts run L"), "{text}");
    assert!(
        text.contains("== refused .env outline: sensitive_path"),
        "{text}"
    );
}

#[cfg(unix)]
#[test]
fn a_link_loop_a_link_out_and_a_credential_name_neither_hang_nor_reach_the_map() {
    let (_scene, root) = repository();
    let outside = tempfile::tempdir().expect("outside");
    write(
        outside.path(),
        "stolen.ts",
        "export const SECRET_SENTINEL_outside = 1;\n",
    );
    std::os::unix::fs::symlink("loop-b", root.join("src/loop-a")).expect("link");
    std::os::unix::fs::symlink("loop-a", root.join("src/loop-b")).expect("link");
    std::os::unix::fs::symlink(outside.path(), root.join("src/out")).expect("link");
    write(
        &root,
        "src/secrets.ts",
        "export const SECRET_SENTINEL_name = 1;\n",
    );
    let text = text_of(&survey(&root, "{}"));
    assert!(!text.contains("SECRET_SENTINEL"), "{text}");
    assert!(
        !text.contains("stolen"),
        "a link out of the root is never followed: {text}"
    );
    assert!(!text.contains("secrets"), "{text}");
    assert!(
        text.contains("\nsrc | 1 | 2 | cli.ts (2) | run, stop | 0 | -\n"),
        "{text}"
    );
}

#[cfg(unix)]
#[test]
fn a_vault_opened_through_a_link_is_the_repository_s_own_vault() {
    let (scene, root) = repository();
    write(
        &root,
        "ontology/order.md",
        "---\nuid: 11111111-1111-4111-8111-111111111111\nkind: domain\ntitle: Order\n---\n\nOrders.\n",
    );
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "start"]);
    let links = tempfile::tempdir().expect("temp dir");
    let linked = links.path().join("vault");
    std::os::unix::fs::symlink(root.join("ontology"), &linked).expect("link");

    let run = run_to_end(
        &[
            ("OATLAS_VAULT", &linked.to_string_lossy()),
            ("OATLAS_REPO_ROOT", &root.to_string_lossy()),
        ],
        call(
            1,
            "patch_concept",
            r#"{"slug":"order","frontmatter":{"description":"What a customer buys."}}"#,
        )
        .as_bytes(),
    );

    let record = std::fs::read_to_string(root.join("ontology/.ontology-atlas/map-analysis.jsonl"))
        .unwrap_or_else(|error| panic!("no record ({error}): {:?}", run.lines));
    let line: Value = serde_json::from_str(record.lines().last().expect("a line")).expect("json");
    assert_eq!(line["sourceDirty"], false, "{line}");
    drop(scene);
}
