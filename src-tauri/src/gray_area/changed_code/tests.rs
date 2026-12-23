use super::*;
use crate::test_folder::TestFolder;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

/// `repo` as Atlas holds it. Git gets the plain spelling, since on Windows it refuses the long one.
fn git(repo: &Path, at: &str, args: &[&str]) {
    let done = Command::new("git")
        .current_dir(confined_files::real_path(repo).unwrap())
        .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
        .args([
            "-c",
            "commit.gpgsign=false",
            "-c",
            "core.hooksPath=/dev/null",
        ])
        .args(args)
        .envs([("GIT_AUTHOR_DATE", at), ("GIT_COMMITTER_DATE", at)])
        .output()
        .unwrap();
    assert!(done.status.success(), "{args:?}: {done:?}");
}

fn commit(repo: &Path, at: &str, file: &str, text: &str, subject: &str) {
    let path = repo.join(file);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
    git(repo, at, &["add", file]);
    git(repo, at, &["commit", "-qm", subject]);
}

fn repo(root: &TestFolder, name: &str) -> PathBuf {
    let at = root.join(name);
    fs::create_dir_all(&at).unwrap();
    git(
        &at,
        "2026-11-01T00:00:00+09:00",
        &["init", "-q", "-b", "main"],
    );
    crate::canonical_root(at.to_str().unwrap()).unwrap()
}

const COUPON: &str = "export function redeem(input: string) {\n  return input.trim();\n}\n";
const LOWER: &str =
    "export function redeem(input: string) {\n  return input.trim().toLowerCase();\n}\n";
const DOCUMENT: &str = "---\nkind: capability\ntitle: Coupon\n---\n# Coupon\n\nCuts the spaces.\n";

fn document(vault: &Path) -> ReadDocument {
    let root = confined_files::VaultRoot::open(vault).unwrap();
    let loaded =
        vault_document::LoadedVault::load(&root, &vault_document::DocumentCache::new()).unwrap();
    let row = json!({
        "uid":"coupon","slug":"coupon","body":"# Coupon\n\nCuts the spaces.\n",
        "frontmatter":{"kind":"capability","title":"Coupon","path":"src/coupon.ts"},
    });
    ReadDocument::of(
        &row,
        loaded
            .documents()
            .iter()
            .find(|read| read.slug() == "coupon"),
    )
    .unwrap()
}

/// The code is often its own repository, where the document's commit is no commit at all.
#[test]
fn a_change_after_the_document_is_told_with_its_commit_and_its_lines() {
    let root = TestFolder::new("changed");
    let (vault, code) = (repo(&root, "vault"), repo(&root, "code"));
    commit(
        &code,
        "2026-11-10T00:00:00+09:00",
        "src/coupon.ts",
        COUPON,
        "feat: redeem",
    );
    commit(
        &vault,
        "2026-11-13T00:00:00+09:00",
        "coupon.md",
        DOCUMENT,
        "docs: coupon",
    );
    crate::git::test_support::connect(&vault, &[("shop", &code)]);
    let read = document(&vault);
    assert_eq!(read.row["definition"], "Cuts the spaces.");
    let of = |read: &ReadDocument| {
        read_drift(vault.to_str().unwrap(), &code, std::slice::from_ref(read))
    };
    assert_eq!(of(&read), Vec::<Value>::new());

    commit(
        &code,
        "2026-12-22T00:00:00+09:00",
        "src/coupon.ts",
        LOWER,
        "feat: lower case",
    );
    let rows = of(&read);
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["subject"], "feat: lower case");
    assert_eq!(rows[0]["documentChangedAt"], "2026-11-13T00:00:00+09:00");
    assert_eq!(
        read_change(vault.to_str().unwrap(), &code, &rows[0]).unwrap(),
        json!({"cut":false,"parts":[{"within":"export function redeem(input: string) {","lines":[
            {"added":false,"text":"  return input.trim();"},
            {"added":true,"text":"  return input.trim().toLowerCase();"},
        ]}]})
    );
}

/// One repository holds both, so the diff starts from the document's own commit.
#[test]
fn a_document_beside_its_code_is_compared_from_its_own_commit() {
    let root = TestFolder::new("beside");
    let code = repo(&root, "shop");
    commit(
        &code,
        "2026-11-10T00:00:00+09:00",
        "src/coupon.ts",
        COUPON,
        "feat: redeem",
    );
    commit(
        &code,
        "2026-11-13T00:00:00+09:00",
        "ontology/coupon.md",
        DOCUMENT,
        "docs: coupon",
    );
    commit(
        &code,
        "2026-12-22T00:00:00+09:00",
        "src/coupon.ts",
        LOWER,
        "feat: lower case",
    );
    let vault = code.join("ontology");
    let at = vault.to_str().unwrap();
    let rows = read_drift(at, &code, &[document(&vault)]);
    assert_eq!(rows.len(), 1);
    let change = read_change(at, &code, &rows[0]).unwrap();
    assert_eq!(change["parts"][0]["lines"].as_array().unwrap().len(), 2);
}

#[test]
fn a_changed_line_stands_under_the_line_that_opens_it_and_a_closed_one_opens_nothing() {
    let file = "fn first() {\n    a();\n    b();\n    c();\n    d();\n}\n\n    loose();\n";
    let diff = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -2,4 +2,4 @@ fn first() {\n     a();\n     b();\n     c();\n-    old();\n+    d();\n@@ -7,1 +7,2 @@ fn first() {\n \n+    loose();\n";
    let parts = changed_parts(diff, file);
    let within: Vec<_> = parts.iter().map(|part| part.within.as_deref()).collect();
    assert_eq!(within, [Some("fn first() {"), None]);
    assert_eq!(parts[0].lines.len(), 2);
}
