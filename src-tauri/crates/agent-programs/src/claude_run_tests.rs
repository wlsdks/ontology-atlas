#![expect(clippy::indexing_slicing, reason = "a test fails by panicking")]

use super::*;

/// One name against one pattern part: `*` is any run of characters, `[...]` one of them and
/// `[!...]` one that is none of them.
fn name_matches(pattern: &str, name: &str) -> bool {
    let mut rest = pattern.chars();
    let mut tail = name.chars();
    match rest.next() {
        None => name.is_empty(),
        Some('*') => {
            name_matches(rest.as_str(), name)
                || (tail.next().is_some() && name_matches(pattern, tail.as_str()))
        }
        Some('[') => {
            let Some((class, rest)) = rest.as_str().split_once(']') else {
                return false;
            };
            let (class, negated) = class
                .strip_prefix('!')
                .map_or((class, false), |c| (c, true));
            tail.next()
                .is_some_and(|c| class.contains(c) != negated && name_matches(rest, tail.as_str()))
        }
        Some(head) => tail.next() == Some(head) && name_matches(rest.as_str(), tail.as_str()),
    }
}

/// The agent's own search skips secret files wherever they sit, and still reads ordinary source,
/// prose and the vault's own concept files that only mention a secret word.
#[test]
fn secret_files_are_denied_to_the_agent_tools_and_ordinary_ones_are_not() {
    let patterns = secret_read_patterns();
    let denied = |path: &str| {
        let lower = path.to_lowercase();
        let names: Vec<&str> = lower.split('/').collect();
        patterns
            .iter()
            .any(|pattern| match pattern.strip_suffix("/**") {
                Some(folder) => names[..names.len() - 1]
                    .iter()
                    .any(|name| name_matches(folder, name)),
                None => names.iter().any(|name| name_matches(pattern, name)),
            })
    };
    for secret in [
        ".env",
        "src/.env.local",
        "prod.env",
        ".envrc",
        ".mcp.json",
        "certs/server.pem",
        "deploy_key",
        "config/secrets.yml",
        ".aws/credentials",
        "config/github-token.txt",
        "gcp-key.json",
        "master-key.json",
        "access_token.json",
        "token.txt",
        "service.keys",
        "config/private.json",
        "config/prod.env.json",
        "config/env.production",
        "db_password.yaml",
        "api_key.conf",
        "credentials.csv",
        "passwords.csv",
        "secrets.db",
        "k8s/kubeconfig.yaml",
        "htpasswd",
        ".claude/settings.local.json",
        "규정/비밀번호.txt",
        "규정/서버비번목록.csv",
        "규정/암호.txt",
        "\u{1107}\u{1175}\u{1106}\u{1175}\u{11af}\u{1107}\u{1165}\u{11ab}\u{1112}\u{1169}.txt",
    ] {
        assert!(denied(secret), "{secret} is readable by the agent");
    }
    for ordinary in [
        "src/app.ts",
        "app/styles/tokens.css",
        ".github/workflows/ci.yml",
        ".gitignore",
        "src/db/primary_key.rs",
        "src/auth/PasswordResetForm.tsx",
        "src/ui/SecretsPanel.tsx",
        "src/api/ApiKeyController.ts",
        "src/secrets/manager.ts",
        "src/vite-env.d.ts",
        "src/private/router.ts",
        "atlas/capabilities/password-reset.md",
        "atlas/capabilities/api-key-rotation.md",
        "atlas/domains/credentials.md",
        "규정/암호화폐.csv",
        "규정/장비번호.csv",
        "규정/\u{110c}\u{1161}\u{11bc}\u{1107}\u{1175}\u{1107}\u{1165}\u{11ab}\u{1112}\u{1169}.csv",
        "atlas/capabilities/비밀번호-변경.md",
        "package.json",
    ] {
        assert!(!denied(ordinary), "{ordinary} is hidden from the agent");
    }
}

#[test]
fn a_run_asks_before_each_tool_that_acts_and_no_mode_takes_that_away() {
    let settings = Value::Object(asks_before_it_acts());
    let permissions = &settings["permissions"];
    let asks = permissions["ask"].as_array().expect("a list");
    for tool in ["Bash", "Edit", "Write", "NotebookEdit", "mcp__*"] {
        assert!(asks.contains(&json!(tool)), "{tool}");
    }
    assert_eq!(permissions["disableBypassPermissionsMode"], "disable");
    assert_eq!(permissions["disableAutoMode"], "disable");
    assert!(permissions.get("allow").is_none());
    let deny = permissions["deny"].as_array().expect("a list");
    assert!(deny.contains(&json!("Read(//**/.env)")));
}

#[test]
fn a_run_in_the_sandbox_asks_for_what_the_sandbox_does_not_hold() {
    let closed = [PathBuf::from("/shop/.git")];
    let settings = Value::Object(runs_in_its_sandbox(&closed));
    let sandbox = &settings["sandbox"];
    assert_eq!(sandbox["filesystem"]["denyWrite"], json!(["/shop/.git"]));
    assert_eq!(sandbox["allowUnsandboxedCommands"], false);
    assert_eq!(sandbox["failIfUnavailable"], true);
    let asked = Value::Object(asks_before_it_acts());
    assert_eq!(settings["permissions"], asked["permissions"]);
}

#[test]
fn a_run_without_tools_refuses_every_one() {
    let settings = Value::Object(has_no_tool());
    assert_eq!(settings["permissions"]["deny"], json!(["*"]));
}
