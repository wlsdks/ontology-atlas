use super::*;
use crate::test_folder::TestFolder;
use crate::vault::grants::EnforcedScope;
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
    crate::verbatim::canonicalize(&at).unwrap()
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

/// A folder open in the app with its code folder connected, under the grants the app holds: content
/// for the vault, source alone for the code. Every history test goes through it, so a read by the
/// wrong grant fails here as it does in the app.
struct Opened<'a> {
    vault: &'a Path,
    code: &'a Path,
    _grants: EnforcedScope,
}

impl<'a> Opened<'a> {
    fn new(vault: &'a Path, code: &'a Path) -> Self {
        crate::test_git::connect(vault, &[("shop", code)]);
        crate::vault::grants::find_repositories_with(|folder| {
            crate::git::find_repo_root(folder).ok().flatten()
        });
        // The repository around the vault needs no pick: opening the vault grants its source.
        let picked: &[&Path] = if vault.starts_with(code) {
            &[]
        } else {
            &[code]
        };
        Self {
            vault,
            code,
            _grants: EnforcedScope::as_the_app(vault, picked),
        }
    }

    fn drift(&self) -> Drift {
        read_drift(
            self.vault.to_str().unwrap(),
            &BoundSource {
                root: self.code.to_path_buf(),
                source_id: String::new(),
                kind: "git".into(),
                binding_digest: String::new(),
            },
            &[document(self.vault)],
        )
    }

    fn rows(&self) -> Vec<Value> {
        let drift = self.drift();
        assert_eq!((drift.dates, drift.undated), (DatesRead::Compared, 0));
        drift.rows
    }

    /// As the page is answered.
    fn change(&self, row: &Value) -> Value {
        let since = ChangedSince {
            path: string(row, "path"),
            document_commit: row["documentCommit"].as_str(),
            document_changed_at: string(row, "documentChangedAt"),
        };
        serde_json::to_value(read_change(self.vault.to_str().unwrap(), self.code, since)).unwrap()
    }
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
    let app = Opened::new(&vault, &code);
    assert_eq!(document(&vault).row["definition"], "Cuts the spaces.");
    assert_eq!(app.rows(), Vec::<Value>::new());

    commit(
        &code,
        "2026-12-22T00:00:00+09:00",
        "src/coupon.ts",
        LOWER,
        "feat: lower case",
    );
    let rows = app.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["subject"], "feat: lower case");
    assert_eq!(rows[0]["documentChangedAt"], "2026-11-13T00:00:00+09:00");
    assert_eq!(
        app.change(&rows[0]),
        json!({"kind":"lines","isCut":false,"parts":[{"within":"export function redeem(input: string) {","lines":[
            {"isAdded":false,"text":"  return input.trim();"},
            {"isAdded":true,"text":"  return input.trim().toLowerCase();"},
        ]}]})
    );
}

/// The branch was made before the document and is newer than what the document was written beside, so
/// by date alone the comparison would start on the branch and call the main line's own code new.
#[test]
fn a_branch_merged_after_the_document_is_no_place_to_compare_from() {
    let root = TestFolder::new("side");
    let (vault, code) = (repo(&root, "vault"), repo(&root, "code"));
    let on =
        |at: &str, text: &str, subject: &str| commit(&code, at, "src/coupon.ts", text, subject);
    let rounded = COUPON.replace("trim()", "trim().normalize()");
    on("2026-11-08T00:00:00+09:00", COUPON, "feat: redeem");
    git(&code, "2026-11-08T00:00:00+09:00", &["branch", "side"]);
    on("2026-11-10T00:00:00+09:00", &rounded, "feat: normalize");
    git(
        &code,
        "2026-11-11T00:00:00+09:00",
        &["checkout", "-q", "side"],
    );
    let at = "2026-11-12T00:00:00+09:00";
    commit(&code, at, "src/other.ts", "export {};\n", "feat: other");
    commit(
        &vault,
        "2026-11-13T00:00:00+09:00",
        "coupon.md",
        DOCUMENT,
        "docs: coupon",
    );
    git(
        &code,
        "2026-11-14T00:00:00+09:00",
        &["checkout", "-q", "main"],
    );
    let merge = ["merge", "-q", "--no-ff", "-m", "merge: side", "side"];
    git(&code, "2026-11-14T00:00:00+09:00", &merge);
    let lower = rounded.replace("normalize()", "normalize().toLowerCase()");
    on("2026-12-22T00:00:00+09:00", &lower, "feat: lower case");

    let app = Opened::new(&vault, &code);
    let change = app.change(&app.rows()[0]);
    assert_eq!(
        change["parts"][0]["lines"],
        json!([
            {"isAdded":false,"text":"  return input.trim().normalize();"},
            {"isAdded":true,"text":"  return input.trim().normalize().toLowerCase();"},
        ])
    );
}

/// The panel shows and sends the code as it stands where a change has no lines, so it must be told
/// when the file itself has to stay unread.
#[test]
fn a_change_with_a_secret_in_it_is_withheld_and_one_without_lines_says_so() {
    let root = TestFolder::new("withheld");
    let (vault, code) = (repo(&root, "vault"), repo(&root, "code"));
    let on = |at: &str, file: &str, text: &str| commit(&code, at, file, text, "feat: change");
    on(
        "2026-11-09T00:00:00+09:00",
        ".env",
        "TOKEN=never-shown-abcdef\n",
    );
    on("2026-11-10T00:00:00+09:00", "src/coupon.ts", COUPON);
    commit(
        &vault,
        "2026-11-13T00:00:00+09:00",
        "coupon.md",
        DOCUMENT,
        "docs: coupon",
    );
    let app = Opened::new(&vault, &code);
    let change = || app.change(&app.rows()[0]);
    let spaced = COUPON.replace("  return", "      return");
    on("2026-12-21T00:00:00+09:00", "src/coupon.ts", &spaced);
    assert_eq!(change(), json!({"kind":"no-lines"}));
    let pasted = format!("{COUPON}// TOKEN=never-shown-abcdef\n");
    on("2026-12-22T00:00:00+09:00", "src/coupon.ts", &pasted);
    assert_eq!(change(), json!({"kind":"withheld"}));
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
    let app = Opened::new(&vault, &code);
    let rows = app.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["subject"], "feat: lower case");
    let change = app.change(&rows[0]);
    assert_eq!(change["parts"][0]["lines"].as_array().unwrap().len(), 2);
}

/// Dates that could not be compared are told apart from nothing having changed, each by its reason.
#[test]
fn dates_that_could_not_be_read_are_never_nothing_found() {
    let root = TestFolder::new("undated");
    let (vault, code) = (repo(&root, "vault"), repo(&root, "code"));
    let day = "2026-11-10T00:00:00+09:00";
    commit(&code, day, "src/coupon.ts", COUPON, "feat: redeem");
    fs::write(vault.join("coupon.md"), DOCUMENT).unwrap();
    let app = Opened::new(&vault, &code);
    let drift = app.drift();
    assert_eq!((drift.dates, drift.undated), (DatesRead::Compared, 1));
    commit(&vault, day, "coupon.md", DOCUMENT, "docs: coupon");
    assert_eq!(app.rows(), Vec::<Value>::new());

    let objects = code.join(".git/objects");
    fs::remove_dir_all(&objects).unwrap();
    fs::create_dir(&objects).unwrap();
    assert_eq!(app.drift().dates, DatesRead::Unread);
    fs::remove_dir_all(code.join(".git")).unwrap();
    assert_eq!(app.drift().dates, DatesRead::CodeWithoutHistory);
    fs::remove_dir_all(vault.join(".git")).unwrap();
    assert_eq!(app.drift().dates, DatesRead::DocumentsWithoutHistory);
}

/// The code folder is read under its own grant and no other: without one nothing is compared, and
/// that is said.
#[test]
fn a_code_folder_without_a_source_grant_is_not_read_and_not_called_quiet() {
    let root = TestFolder::new("ungranted");
    let (vault, code) = (repo(&root, "vault"), repo(&root, "code"));
    let on = |repo: &Path, day: &str, file: &str, text: &str| {
        commit(
            repo,
            &format!("2026-11-{day}T00:00:00+09:00"),
            file,
            text,
            "feat: change",
        );
    };
    on(&vault, "10", "coupon.md", DOCUMENT);
    on(&code, "11", "src/coupon.ts", COUPON);
    let app = Opened::new(&vault, &code);
    assert_eq!(app.rows().len(), 1);
    let _vault_alone = EnforcedScope::as_the_app(&vault, &[]);
    let drift = app.drift();
    assert_eq!((drift.dates, drift.rows.len()), (DatesRead::Unread, 0));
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

#[test]
fn a_new_function_is_one_place_and_its_first_line_is_said_once() {
    let diff = "@@ -1,2 +1,5 @@\n const wallet = new Map();\n \n+export function fail() {\n+  keep();\n+}\n";
    let file = "const wallet = new Map();\n\nexport function fail() {\n  keep();\n}\n";
    let parts = changed_parts(diff, file);
    assert_eq!(parts.len(), 1);
    assert_eq!(parts[0].within, None);
    assert_eq!(parts[0].lines.len(), 3);
}
