use super::window::{WINDOW_MAX_BYTES, WINDOW_MAX_LINES, window_of};
use super::*;
use serde_json::{Value, json};

use granted_vault::{EnforcedScope, grant_source_root};

const PLANTED: &str = "sk-test-PLANTED";

struct Fixture {
    #[cfg_attr(
        not(unix),
        allow(
            dead_code,
            reason = "holds the folder for the test; only the Unix link tests read it"
        )
    )]
    base: crate::test_folder::TestFolder,
    repo: PathBuf,
    vault: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let base = crate::test_folder::TestFolder::canonical("code-reader");
        fs::create_dir_all(base.join("repo")).unwrap();
        fs::create_dir_all(base.join("vault/.ontology-atlas")).unwrap();
        fs::create_dir_all(base.join("outside")).unwrap();
        let fixture = Self {
            repo: base.join("repo"),
            vault: base.join("vault"),
            base,
        };
        fixture.bind(&[("project", fixture.repo.clone())]);
        fixture
    }

    fn bind(&self, bindings: &[(&str, PathBuf)]) {
        let rows: Vec<Value> = bindings
            .iter()
            .map(|(slug, root)| {
                let root_text = root.to_string_lossy();
                let id = ::project_source::source_digest(&[b"folder", root_text.as_bytes()]);
                json!({"projectSlug":slug,"sourceId":id,"rootPath":root_text,"kind":"folder","boundAt":"2026-11-24","receipt":{"projectSlug":slug,"sourceId":id,"sourceKind":"folder"}})
            })
            .collect();
        fs::write(
            self.vault.join(BINDINGS_FILE),
            json!({"contractVersion":1,"bindings":rows}).to_string(),
        )
        .unwrap();
    }

    fn grant(&self) -> EnforcedScope {
        let scope = EnforcedScope::granting(std::slice::from_ref(&self.vault));
        grant_source_root(&self.repo);
        scope
    }

    fn put(&self, relative: &str, content: impl AsRef<[u8]>) {
        let path = self.repo.join(relative);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    fn read(&self, relative: &str) -> Result<CodeWindow, String> {
        read_code_window(
            self.vault.to_string_lossy().into_owned(),
            relative.into(),
            1,
            WINDOW_MAX_LINES,
        )
    }

    fn stamp(&self, relative: &str) -> Result<CodeFileStamp, String> {
        code_file_stamp(self.vault.to_string_lossy().into_owned(), relative.into())
    }
}

#[cfg(unix)]
fn link(target: impl AsRef<Path>, at: &Path) {
    fs::create_dir_all(at.parent().unwrap()).unwrap();
    std::os::unix::fs::symlink(target, at).unwrap();
}

fn numbered(count: usize) -> String {
    (1..=count).map(|n| format!("line {n}\n")).collect()
}

#[cfg(unix)]
#[test]
fn reads_a_window_of_a_file_in_the_connected_folder() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put("src/billing/invoice.ts", numbered(30));
    let window = read_code_window(
        f.vault.to_string_lossy().into_owned(),
        "./src/billing/invoice.ts".into(),
        10,
        5,
    )
    .unwrap();
    assert_eq!(
        window.lines,
        ["line 10", "line 11", "line 12", "line 13", "line 14"]
    );
    assert_eq!(window.first_line, 10);
    assert_eq!(window.total_lines, 30);
    assert_eq!(window.cut_line, None);
    assert!(window.last_modified > 0);
    let stamp = f.stamp("src/billing/invoice.ts").unwrap();
    assert_eq!(stamp.bytes, window.bytes);
}

#[cfg(unix)]
#[test]
fn a_secret_written_out_in_a_file_is_hidden() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put("notes.txt", "one\nAPI_KEY=swordfish\n");
    let lines = f.read("notes.txt").unwrap().lines;
    assert_eq!(lines, ["one", "API_KEY=••••"]);
}

#[cfg(unix)]
#[test]
fn reads_a_hangul_path_as_it_is_on_disk() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put("문서/결제.ts", "const 금액 = 1;\n");
    assert_eq!(f.read("문서/결제.ts").unwrap().lines, ["const 금액 = 1;"]);
}

#[cfg(unix)]
#[test]
fn refuses_a_path_that_leaves_the_folder_and_returns_no_text() {
    let f = Fixture::new();
    let _scope = f.grant();
    fs::write(f.base.join("outside/leak.ts"), PLANTED).unwrap();
    for path in [
        "../outside/leak.ts",
        "src/../../outside/leak.ts",
        &f.base.join("outside/leak.ts").to_string_lossy(),
        "src\\..\\..\\outside\\leak.ts",
        "",
    ] {
        let error = f.read(path).unwrap_err();
        assert_eq!(error, OUTSIDE, "{path:?}");
        assert!(!error.contains(PLANTED));
    }
}

#[cfg(unix)]
#[test]
fn refuses_a_link_out_of_the_folder() {
    let f = Fixture::new();
    let _scope = f.grant();
    fs::write(f.base.join("outside/leak.ts"), PLANTED).unwrap();
    link(f.base.join("outside/leak.ts"), &f.repo.join("src/leak.ts"));
    link(f.base.join("outside"), &f.repo.join("vendor"));
    assert_eq!(f.read("src/leak.ts").unwrap_err(), OUTSIDE);
    assert_eq!(f.read("vendor/leak.ts").unwrap_err(), OUTSIDE);
    assert_eq!(f.stamp("src/leak.ts").unwrap_err(), OUTSIDE);
}

#[cfg(unix)]
#[test]
fn refuses_an_in_folder_link_to_a_secret_name() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put(".env", PLANTED);
    link(f.repo.join(".env"), &f.repo.join("src/config.ts"));
    assert_eq!(f.read("src/config.ts").unwrap_err(), SECRET);
}

#[cfg(unix)]
#[test]
fn refuses_secret_names_git_internals_and_unlisted_dot_folders() {
    let f = Fixture::new();
    let _scope = f.grant();
    for (path, refusal) in [
        (".env", SECRET),
        ("config/.env.local", SECRET),
        ("deploy/server.pem", SECRET),
        ("ops/credentials.json", SECRET),
        (".git/config", HIDDEN),
        (".GIT/HEAD", HIDDEN),
        ("vendor.git/config", HIDDEN),
        ("vendor.git/.env", SECRET),
        ("vendor.git/credentials/a.md", SECRET),
        (".vscode/settings.json", HIDDEN),
        (".mcp.json", HIDDEN),
        (".claude/settings.json", HIDDEN),
    ] {
        f.put(path, PLANTED);
        assert_eq!(f.read(path).unwrap_err(), refusal, "{path:?}");
    }
    f.put(".claude/rules/forbidden.md", "# rules\n");
    f.put(".gitignore", "out/\n");
    assert_eq!(
        f.read(".claude/rules/forbidden.md").unwrap().lines,
        ["# rules"]
    );
    assert_eq!(f.read(".gitignore").unwrap().lines, ["out/"]);
}

#[cfg(unix)]
#[test]
fn refuses_key_files_the_harness_table_does_not_name() {
    let f = Fixture::new();
    let _scope = f.grant();
    for path in [
        "deploy/prod.env",
        "env",
        "infra/terraform.tfvars",
        "infra/terraform.tfstate",
        "infra/terraform.tfstate.backup",
        "client_secret_1234.apps.json",
        "app-firebase-adminsdk-ab12c.json",
        "credentials-prod.json",
        "my-secrets.yaml",
        "token.json",
        "api_token.json",
        "github-token.txt",
        "accessToken.json",
        "APIToken.yaml",
        "passwords.txt",
        "htpasswd",
        "local.settings.json",
        "config/database.yml",
        "oauth_tokens.json",
        "api_token_prod.json",
        "token.prod.json",
        "token_cache.json",
        "github_token.backup.txt",
        "appsecrets.json",
        "secretkey.json",
        "password_reset_tokens.yml",
        "reset-credentials.json",
        "key.json",
        "keys.json",
        "sa-key.json",
        "serviceAccountKey.json",
        "env.yml",
        "env.production",
        "passwords.csv",
        "password",
        "db_password.cfg",
        "terraform.tfvars.json",
        "passwords/list.txt",
        "tokens/github.txt",
        "ops/Passwords.TXT",
        "ops/CLIENT_SECRET_9.JSON",
    ] {
        f.put(path, PLANTED);
        assert_eq!(f.read(path).unwrap_err(), SECRET, "{path:?}");
        assert_eq!(f.stamp(path).unwrap_err(), SECRET, "{path:?}");
    }
    for path in [
        "docker-compose.override.yml",
        "src/auth/token.ts",
        "package.json",
        "design-tokens.json",
        "styles/tokens.css",
        "tokenizer.json",
        "tokenizer_config.json",
        "locales/en/password-reset.json",
        "secret_scanning.yml",
        "schemas/credential-schema.json",
        "docs/password-policy.md",
        "tokens.json",
        "theme-tokens.json",
        "keyboard.json",
        "src/env.ts",
        "src/env.d.ts",
        "src/auth/password.ts",
        "src/SecretsManager.java",
    ] {
        f.put(path, "plain\n");
        assert_eq!(f.read(path).unwrap().lines, ["plain"], "{path:?}");
    }
}

#[cfg(unix)]
#[test]
fn refuses_a_bound_root_inside_a_hidden_folder_of_the_grant() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put(".git/config", PLANTED);
    f.put(".claude/settings.json", PLANTED);
    f.put(".codex/config.toml", PLANTED);
    f.put(".vscode/settings.json", PLANTED);
    f.put("vendor.git/config", PLANTED);
    for (folder, file) in [
        (".git", "config"),
        (".claude", "settings.json"),
        (".codex", "config.toml"),
        (".vscode", "settings.json"),
        ("vendor.git", "config"),
    ] {
        f.bind(&[("project", f.repo.join(folder))]);
        let error = f.read(file).unwrap_err();
        assert_eq!(error, HIDDEN, "{folder}/{file}");
        assert!(!error.contains(PLANTED));
    }
}

#[cfg(unix)]
#[test]
fn reads_a_folder_the_person_picked_inside_a_dot_folder() {
    let f = Fixture::new();
    let _scope = f.grant();
    let picked = f.repo.join(".projects/app");
    fs::create_dir_all(&picked).unwrap();
    fs::write(picked.join("main.ts"), "main\n").unwrap();
    grant_source_root(&picked);
    f.bind(&[("project", picked)]);
    assert_eq!(f.read("main.ts").unwrap().lines, ["main"]);
}

#[cfg(unix)]
#[test]
fn a_binding_in_any_folder_of_the_vault_cannot_name_a_hidden_root() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put(".git/config", PLANTED);
    let decoy = f.vault.join("notes/decoy");
    fs::create_dir_all(decoy.join(".ontology-atlas")).unwrap();
    let root = f.repo.join(".git");
    let root_text = root.to_string_lossy();
    let id = ::project_source::source_digest(&[b"folder", root_text.as_bytes()]);
    fs::write(
        decoy.join(BINDINGS_FILE),
        json!({"contractVersion":1,"bindings":[{"projectSlug":"x","sourceId":id,"rootPath":root_text,"kind":"folder","boundAt":"2026-11-24","receipt":{"projectSlug":"x","sourceId":id,"sourceKind":"folder"}}]}).to_string(),
    )
    .unwrap();
    let error = read_code_window(
        decoy.to_string_lossy().into_owned(),
        "config".into(),
        1,
        400,
    )
    .unwrap_err();
    assert_eq!(error, HIDDEN);
}

#[cfg(unix)]
#[test]
fn a_link_out_answers_the_same_whether_or_not_its_target_exists() {
    let f = Fixture::new();
    let _scope = f.grant();
    fs::write(f.base.join("outside/exists.txt"), PLANTED).unwrap();
    link(f.base.join("outside/exists.txt"), &f.repo.join("src/a.ts"));
    link(f.base.join("outside/absent.txt"), &f.repo.join("src/b.ts"));
    link(f.base.join("outside/absent-folder"), &f.repo.join("vendor"));
    for path in ["src/a.ts", "src/b.ts", "vendor/c.ts"] {
        assert_eq!(f.read(path).unwrap_err(), OUTSIDE, "{path:?}");
        assert_eq!(f.stamp(path).unwrap_err(), OUTSIDE, "{path:?}");
    }
}

#[cfg(not(unix))]
#[test]
fn another_system_reads_nothing_and_says_so() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put("src/a.ts", PLANTED);
    let error = f.read("src/a.ts").unwrap_err();
    assert_eq!(error, OTHER_SYSTEM);
    assert!(!error.contains(PLANTED));
    assert_eq!(f.stamp("src/a.ts").unwrap_err(), OTHER_SYSTEM);
}

#[cfg(unix)]
#[test]
fn a_file_of_the_bound_is_read_and_one_byte_more_is_refused() {
    let f = Fixture::new();
    let _scope = f.grant();
    let limit = usize::try_from(CODE_FILE_MAX_BYTES).unwrap();
    f.put("big.ts", "a\n".repeat(limit / 2));
    let window = f.read("big.ts").unwrap();
    assert_eq!(window.lines.len(), WINDOW_MAX_LINES as usize);
    assert_eq!(window.total_lines as usize, limit / 2);
    f.put("over.ts", "a".repeat(limit + 1));
    assert_eq!(f.read("over.ts").unwrap_err(), TOO_LARGE);
    assert_eq!(f.stamp("over.ts").unwrap_err(), TOO_LARGE);
    f.put("three.ts", "a".repeat(3 * 1024 * 1024));
    assert_eq!(f.read("three.ts").unwrap_err(), TOO_LARGE);
}

#[cfg(unix)]
#[test]
fn refuses_binary_and_folders_as_not_text() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put("logo.png", [0x89, b'P', b'N', b'G', 0, 1, 2]);
    f.put("latin1.txt", [0xE9, b'a']);
    f.put("src/inner/a.ts", "a\n");
    assert_eq!(f.read("logo.png").unwrap_err(), NOT_TEXT);
    assert_eq!(f.read("latin1.txt").unwrap_err(), NOT_TEXT);
    assert_eq!(f.read("src/inner").unwrap_err(), NOT_TEXT);
}

#[cfg(unix)]
#[test]
fn a_missing_file_is_gone() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put("src/a.ts", "a\n");
    assert_eq!(f.read("src/renamed.ts").unwrap_err(), GONE);
    assert_eq!(f.read("src/a.ts/child.ts").unwrap_err(), GONE);
}

#[cfg(unix)]
#[test]
fn no_binding_and_several_bindings_are_not_connected() {
    let f = Fixture::new();
    let _scope = f.grant();
    f.put("src/a.ts", PLANTED);
    fs::remove_file(f.vault.join(BINDINGS_FILE)).unwrap();
    assert_eq!(f.read("src/a.ts").unwrap_err(), NOT_CONNECTED);
    f.bind(&[]);
    assert_eq!(f.read("src/a.ts").unwrap_err(), NOT_CONNECTED);
    f.bind(&[("one", f.repo.clone()), ("two", f.repo.clone())]);
    assert_eq!(f.read("src/a.ts").unwrap_err(), NOT_CONNECTED);
    fs::write(f.vault.join(BINDINGS_FILE), "{not json").unwrap();
    assert_eq!(f.read("src/a.ts").unwrap_err(), NOT_CONNECTED);
}

#[cfg(unix)]
#[test]
fn a_moved_or_ungranted_folder_is_access_lost() {
    let f = Fixture::new();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&f.vault));
    f.put("src/a.ts", PLANTED);
    let ungranted = f.base.join("ungranted");
    fs::create_dir_all(&ungranted).unwrap();
    f.bind(&[("project", ungranted)]);
    assert_eq!(f.read("src/a.ts").unwrap_err(), ACCESS_LOST);
    f.bind(&[("project", f.base.join("moved-away"))]);
    assert_eq!(f.read("src/a.ts").unwrap_err(), ACCESS_LOST);
}

#[test]
fn a_window_stays_within_its_line_and_byte_bounds() {
    let many = numbered(1000);
    let window = window_of(&many, 1, 10_000);
    assert_eq!(window.lines.len(), WINDOW_MAX_LINES as usize);
    assert_eq!(window.total_lines, 1000);

    let wide = format!("{}\n", "x".repeat(1000)).repeat(200);
    let window = window_of(&wide, 1, WINDOW_MAX_LINES);
    assert!(window.lines.len() < WINDOW_MAX_LINES as usize);
    assert_eq!(window.cut_line, None);
    assert!(window.lines.iter().map(String::len).sum::<usize>() <= WINDOW_MAX_BYTES);

    let one_long_line = "가".repeat(WINDOW_MAX_BYTES);
    let window = window_of(&one_long_line, 1, 1);
    assert_eq!(window.cut_line, Some(1));
    assert!(window.lines[0].len() <= WINDOW_MAX_BYTES);
}

#[test]
fn a_window_past_the_end_returns_no_lines_and_the_true_total() {
    let window = window_of("a\r\nb\r\nc\n", 9, 5);
    assert!(window.lines.is_empty());
    assert_eq!(window.total_lines, 3);
    assert_eq!(window_of("a\r\nb\r\n", 0, 5).lines, ["a", "b"]);
    assert_eq!(window_of("", 1, 5).total_lines, 0);
    assert_eq!(window_of("no newline", 1, 5).lines, ["no newline"]);
}

#[test]
fn the_only_bound_project_needs_exactly_one_binding() {
    assert_eq!(
        only_bound_project(r#"{"bindings":[{"projectSlug":"p"}]}"#),
        Some("p".into())
    );
    assert_eq!(only_bound_project(r#"{"bindings":[]}"#), None);
    assert_eq!(
        only_bound_project(r#"{"bindings":[{"projectSlug":"a"},{"projectSlug":"b"}]}"#),
        None
    );
    assert_eq!(
        only_bound_project(r#"{"bindings":[{"projectSlug":3}]}"#),
        None
    );
    assert_eq!(only_bound_project("[]"), None);
}
