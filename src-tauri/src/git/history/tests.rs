use super::*;
use crate::git::find_repo_root;
use std::process::Command;

struct Repo {
    root: crate::test_folder::TestFolder,
    _scope: crate::vault::grants::EnforcedScope,
}
impl Repo {
    fn new() -> Self {
        let root = crate::test_folder::TestFolder::canonical("history");
        let result = Self {
            _scope: crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&root)),
            root,
        };
        for args in [
            vec!["init", "-q"],
            vec!["config", "user.email", "fixture@example.invalid"],
            vec!["config", "user.name", "Atlas fixture"],
            vec!["config", "commit.gpgsign", "false"],
            vec!["config", "core.autocrlf", "false"],
        ] {
            result.git(&args);
        }
        result
    }
    fn git(&self, args: &[&str]) {
        let out = Command::new("git")
            .args(args)
            .current_dir(&self.root)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
    }
    fn commit(&self, path: &str, body: &[u8]) {
        fs::create_dir_all(self.root.join(path).parent().unwrap()).unwrap();
        fs::write(self.root.join(path), body).unwrap();
        self.git(&["add", path]);
        self.git(&["commit", "-qm", "fixture"]);
    }
    fn path(&self) -> &str {
        self.root.to_str().unwrap()
    }
}

#[test]
fn references_do_not_retain_bodies_and_reads_stay_on_the_listed_commit() {
    let repo = Repo::new();
    for n in 0..12 {
        repo.commit(
            "도메인.md",
            format!("{n}\n{}", "x".repeat(1024 * 1024)).as_bytes(),
        );
    }
    let refs = list(repo.path(), &["도메인".into()], None).unwrap();
    let metadata_bytes = serde_json::to_vec(&refs).unwrap().len();
    assert_eq!(refs.len(), 12);
    assert!(metadata_bytes < 4096);
    repo.commit("도메인.md", b"new head must not replace the listed version");
    let body = content(repo.path(), "도메인", &refs[0].revision)
        .unwrap()
        .unwrap();
    assert!(body.starts_with("11\n"));
    println!(
        "HISTORY_STREAM references={} metadata_bytes={} largest_body_bytes={}",
        refs.len(),
        metadata_bytes,
        body.len()
    );
}

#[test]
fn exact_byte_budget_survives_and_one_extra_byte_is_refused() {
    let repo = Repo::new();
    repo.commit("domain.md", &vec![b'x'; MAX_CONTENT_BYTES as usize]);
    let refs = list(repo.path(), &["domain".into()], None).unwrap();
    assert_eq!(
        content(repo.path(), "domain", &refs[0].revision)
            .unwrap()
            .unwrap()
            .len(),
        MAX_CONTENT_BYTES as usize
    );
    repo.commit("domain.md", &vec![b'x'; MAX_CONTENT_BYTES as usize + 1]);
    let refs = list(repo.path(), &["domain".into()], None).unwrap();
    assert!(
        matches!(content(repo.path(), "domain", &refs[0].revision), Err(error) if error.starts_with("git-history-too-large"))
    );
}

#[test]
fn missing_versions_and_invalid_utf8_have_distinct_outcomes() {
    let repo = Repo::new();
    repo.commit("domain.md", b"valid");
    repo.git(&["rm", "domain.md"]);
    repo.git(&["commit", "-qm", "delete"]);
    let refs = list(repo.path(), &["domain".into()], None).unwrap();
    assert_eq!(
        content(repo.path(), "domain", &refs[0].revision).unwrap(),
        None
    );
    repo.commit("domain.md", &[0xff]);
    let refs = list(repo.path(), &["domain".into()], None).unwrap();
    assert!(
        content(repo.path(), "domain", &refs[0].revision)
            .unwrap_err()
            .starts_with("git-history-unavailable")
    );
}

#[test]
fn path_grants_traversal_and_revision_syntax_are_enforced() {
    let repo = Repo::new();
    repo.commit("domain.md", b"valid");
    let refs = list(repo.path(), &["domain".into()], None).unwrap();
    assert!(content(repo.path(), "../domain", &refs[0].revision).is_err());
    assert!(content(repo.path(), "domain", "HEAD:domain.md").is_err());
    let _deny = crate::vault::grants::EnforcedScope::granting(&[]);
    assert!(
        list(repo.path(), &["domain".into()], None)
            .unwrap_err()
            .starts_with("vault-root-not-granted")
    );
    assert!(
        content(repo.path(), "domain", &refs[0].revision)
            .unwrap_err()
            .starts_with("vault-root-not-granted")
    );
}

#[test]
fn one_request_reads_the_history_of_at_most_the_slug_cap() {
    let repo = Repo::new();
    let slugs: Vec<String> = (0..=MAX_FRESHNESS_SLUGS)
        .map(|n| format!("node-{n:03}"))
        .collect();
    for slug in &slugs {
        fs::write(repo.root.join(format!("{slug}.md")), slug).unwrap();
    }
    repo.git(&["add", "."]);
    repo.git(&["commit", "-qm", "fixture"]);
    let refs = list(repo.path(), &slugs, None).unwrap();
    let read: Vec<&str> = refs.iter().map(|r| r.slug.as_str()).collect();
    assert_eq!(read.len(), MAX_FRESHNESS_SLUGS);
    assert_eq!(read, slugs[..MAX_FRESHNESS_SLUGS]);
    assert_eq!(MAX_FRESHNESS_SLUGS, 64);
}

#[test]
fn a_slug_that_climbs_out_of_a_nested_vault_lists_nothing() {
    let repo = Repo::new();
    repo.commit("vault/domain.md", b"inside");
    repo.commit("domain.md", b"outside");
    let outside = list(repo.path(), &["domain".into()], None).unwrap();
    let vault = repo.root.join("vault");
    let _scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault));
    let vault = vault.to_str().unwrap();
    assert!(list(vault, &["../domain".into()], None).unwrap().is_empty());
    assert!(content(vault, "../domain", &outside[0].revision).is_err());
}

#[test]
fn bounded_reads_keep_nested_vault_scope_and_disable_repository_execution() {
    let repo = Repo::new();
    repo.commit("vault/domain.md", b"inside");
    repo.commit("domain.md", b"outside");
    let marker = repo.root.join("executed");
    let trap = format!("touch {}", marker.display());
    repo.git(&["config", "core.fsmonitor", &trap]);
    repo.git(&["config", "diff.external", &trap]);
    repo.git(&["config", "diff.trap.textconv", &trap]);
    repo.git(&["config", "filter.trap.smudge", &trap]);
    fs::write(
        repo.root.join(".gitattributes"),
        "*.md diff=trap filter=trap\n",
    )
    .unwrap();
    let vault = repo.root.join("vault");
    let _scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault));
    let refs = list(vault.to_str().unwrap(), &["domain".into()], None).unwrap();
    assert_eq!(
        content(vault.to_str().unwrap(), "domain", &refs[0].revision)
            .unwrap()
            .as_deref(),
        Some("inside")
    );
    assert!(!marker.exists());
}

#[test]
fn repository_discovery_rejects_an_unrelated_worktree() {
    let selected = Repo::new();
    selected.commit("domain.md", b"selected");
    let other = Repo::new();
    other.commit("domain.md", b"unrelated");
    selected.git(&["config", "core.worktree", other.path()]);
    let _scope =
        crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&selected.root));
    assert!(find_repo_root(&selected.root).unwrap().is_none());
    assert!(list(selected.path(), &["domain".into()], None).is_err());
}

#[test]
fn an_unavailable_blob_is_not_a_deleted_file_and_does_not_fetch_implicitly() {
    let donor = Repo::new();
    donor.commit("domain.md", b"local fixture blob");
    donor.git(&["config", "uploadpack.allowAnySHA1InWant", "true"]);
    let repo = Repo::new();
    repo.commit("domain.md", b"local fixture blob");
    let refs = list(repo.path(), &["domain".into()], None).unwrap();
    let oid = Command::new("git")
        .args(["rev-parse", "HEAD:domain.md"])
        .current_dir(&repo.root)
        .output()
        .unwrap();
    assert!(oid.status.success());
    let oid = String::from_utf8(oid.stdout).unwrap();
    let oid = oid.trim();
    assert_eq!(repo.root.parent(), donor.root.parent());
    let local_remote = format!("../{}", donor.root.file_name().unwrap().to_str().unwrap());
    repo.git(&["config", "remote.origin.url", &local_remote]);
    repo.git(&["config", "remote.origin.promisor", "true"]);
    repo.git(&["config", "extensions.partialClone", "origin"]);
    fs::remove_file(
        repo.root
            .join(".git/objects")
            .join(&oid[..2])
            .join(&oid[2..]),
    )
    .unwrap();
    assert!(
        matches!(content(repo.path(), "domain", &refs[0].revision), Err(error) if error.starts_with("git-history-unavailable"))
    );
    let control = Command::new("git")
        .args(["cat-file", "blob", oid])
        .current_dir(&repo.root)
        .env("GIT_ALLOW_PROTOCOL", "file")
        .env("GIT_NO_LAZY_FETCH", "0")
        .output()
        .unwrap();
    assert!(
        control.status.success(),
        "{}",
        String::from_utf8_lossy(&control.stderr)
    );
    assert_eq!(control.stdout, b"local fixture blob");
}

#[test]
fn an_unreadable_head_is_not_an_empty_history() {
    let repo = Repo::new();
    repo.commit("domain.md", b"valid");
    fs::write(
        repo.root.join(".git/HEAD"),
        "1111111111111111111111111111111111111111\n",
    )
    .unwrap();
    assert!(
        matches!(list(repo.path(), &["domain".into()], None), Err(error) if error.starts_with("git-history-unavailable"))
    );
}

#[cfg(unix)]
#[test]
fn signed_history_does_not_execute_repository_programs() {
    use std::io::Write;
    use std::os::unix::fs::PermissionsExt;
    use std::process::Stdio;
    let repo = Repo::new();
    repo.commit("domain.md", b"valid");
    let out = Command::new("git")
        .args(["rev-parse", "HEAD^{tree}"])
        .current_dir(&repo.root)
        .output()
        .unwrap();
    assert!(out.status.success());
    let tree = String::from_utf8(out.stdout).unwrap();
    let object = format!(
        "tree {}\nauthor Fixture <fixture@example.invalid> 1700000000 +0000\ncommitter Fixture <fixture@example.invalid> 1700000000 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n fixture\n -----END PGP SIGNATURE-----\n\nFixture\n",
        tree.trim()
    );
    let mut hash = Command::new("git")
        .args(["hash-object", "-t", "commit", "-w", "--stdin"])
        .current_dir(&repo.root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    hash.stdin
        .take()
        .unwrap()
        .write_all(object.as_bytes())
        .unwrap();
    let out = hash.wait_with_output().unwrap();
    assert!(out.status.success());
    let commit = String::from_utf8(out.stdout).unwrap();
    repo.git(&["update-ref", "HEAD", commit.trim()]);
    let program = repo.root.join("fake-gpg");
    let marker = repo.root.join("executed");
    fs::write(
        &program,
        format!(
            "#!/bin/sh\nprintf executed > '{}'\nexit 0\n",
            marker.display()
        ),
    )
    .unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    repo.git(&["config", "log.showSignature", "true"]);
    repo.git(&["config", "gpg.program", program.to_str().unwrap()]);
    let refs = list(repo.path(), &["domain".into()], None).unwrap();
    assert_eq!(refs.len(), 1);
    assert!(!marker.exists());
    let control = Command::new("git")
        .args(["log", "-1", "--format=%H"])
        .current_dir(&repo.root)
        .output()
        .unwrap();
    assert!(control.status.success());
    assert!(
        marker.exists(),
        "the planted program must be executable in the unguarded control"
    );
}
