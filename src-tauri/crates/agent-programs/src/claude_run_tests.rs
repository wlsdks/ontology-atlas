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

fn rules(added: &AddedRules<'_>) -> Value {
    Value::Object(follows_the_person(added))["permissions"].clone()
}

fn has(rules: &Value, list: &str, rule: &str) -> bool {
    rules[list]
        .as_array()
        .expect("a list")
        .contains(&json!(rule))
}

const ATLAS: ToolsOfAtlas<'_> = ToolsOfAtlas {
    server: "atlas-vault-abc",
    open: &["add_concept", "get_concept"],
};

#[test]
fn a_run_that_nothing_is_said_of_asks_for_secrets_alone_and_takes_no_mode_away() {
    let settings = Value::Object(follows_the_person(&AddedRules::default()));
    let named: Vec<_> = settings.as_object().expect("settings").keys().collect();
    assert_eq!(named, ["permissions"]);
    let permissions = &settings["permissions"];
    let named: Vec<_> = permissions.as_object().expect("rules").keys().collect();
    assert_eq!(named, ["allow", "ask", "deny"]);
    assert_eq!(permissions["ask"], json!(secret_files()));
    assert!(has(permissions, "ask", "Read(//**/.env)"));
    assert_eq!(
        (&permissions["allow"], &permissions["deny"]),
        (&json!([]), &json!([]))
    );
}

#[test]
fn the_tools_of_atlas_go_unasked_by_the_name_of_this_run_alone() {
    let added = AddedRules {
        atlas: Some(ATLAS),
        ..AddedRules::default()
    };
    let open = json!([
        "mcp__atlas-vault-abc__add_concept",
        "mcp__atlas-vault-abc__get_concept"
    ]);
    assert_eq!(rules(&added)["allow"], open);
}

/// `folder` as a whole address of this system, which on Windows begins with a drive.
fn whole(folder: &str) -> String {
    if cfg!(windows) {
        format!("C:{folder}")
    } else {
        folder.into()
    }
}

/// The same folder as a rule of Claude Code names it.
fn in_a_rule(folder: &str) -> String {
    if cfg!(windows) {
        format!("/c{folder}")
    } else {
        folder.into()
    }
}

#[test]
fn the_connected_code_is_read_unasked_and_not_written_and_its_secrets_ask() {
    let code = [
        PathBuf::from(whole("/work/code")),
        PathBuf::from(whole("/work/[a]*")),
    ];
    let rules = rules(&AddedRules {
        code: &code,
        ..AddedRules::default()
    });
    let read = format!("Read(/{}/**)", in_a_rule("/work/code"));
    assert_eq!(rules["allow"], json!([read]));
    assert!(has(&rules, "ask", "Read(//**/.env)"));
    assert!(rules.get("additionalDirectories").is_none());
}

#[test]
fn a_change_of_the_sources_asks_and_a_removal_where_there_are_some() {
    let of = |folder: &str, is_there| {
        let folder = whole(folder);
        let folder = Path::new(&folder);
        rules(&AddedRules {
            sources: Some(Sources { folder, is_there }),
            ..AddedRules::default()
        })
    };
    let there = of("/map/sources", true);
    let edit = format!("Edit(/{}/**)", in_a_rule("/map/sources"));
    for rule in [&edit, "Bash(rm *)", "Bash(mv *)"] {
        assert!(has(&there, "ask", rule), "{rule}");
    }
    assert!(!has(&of("/map/sources", false), "ask", "Bash(rm *)"));
    assert!(has(&of("/map (1)/sources", true), "ask", "Edit"));
}

#[test]
fn a_run_on_a_fix_writes_in_its_folder_alone() {
    let of = |writes| {
        rules(&AddedRules {
            writes,
            ..AddedRules::default()
        })
    };
    let blocks = "blockWritesOutsideWorkingDirectories";
    assert_eq!(of(Writes::InItsFolder)[blocks], true);
    assert!(of(Writes::WhereTheyMay).get(blocks).is_none());
}

#[test]
fn a_run_without_tools_refuses_every_one() {
    let settings = Value::Object(has_no_tool());
    assert_eq!(settings["permissions"]["deny"], json!(["*"]));
}

#[test]
fn a_run_that_needs_a_sandbox_runs_nothing_outside_it_and_hides_every_secret_from_it() {
    let closed = [PathBuf::from("/fix/.git"), PathBuf::from("/code/.git")];
    let settings = Value::Object(follows_the_person(&AddedRules {
        sandbox_closes: Some(&closed),
        ..AddedRules::default()
    }));
    let sandbox = &settings["sandbox"];
    for (switch, is) in [
        ("enabled", true),
        ("failIfUnavailable", true),
        ("autoAllowBashIfSandboxed", true),
        ("allowUnsandboxedCommands", false),
    ] {
        assert_eq!(sandbox[switch], is, "{switch}");
    }
    assert_eq!(sandbox["filesystem"]["denyWrite"], json!(closed));
    assert_eq!(sandbox["network"]["allowedDomains"], json!([]));
    assert_eq!(settings["permissions"]["deny"], json!(secret_files()));
    let usual = follows_the_person(&AddedRules::default());
    assert!(usual.get("sandbox").is_none());
}

#[test]
fn a_folder_of_windows_is_named_as_claude_code_matches_it() {
    let named = with_the_drive_as_a_folder;
    for (folder, name) in [
        (r"C:\Users\민 수\code", "/c/Users/민 수/code"),
        (r"\\?\D:\work", "/d/work"),
        ("C:/work", "/c/work"),
    ] {
        assert_eq!(named(folder).as_deref(), Some(name));
    }
    for unnamed in [
        r"\\server\share\work",
        r"\\?\UNC\server\share",
        r"C:work",
        "work",
    ] {
        assert_eq!(named(unnamed), None, "{unnamed}");
    }
}

#[cfg(windows)]
#[test]
fn what_is_refused_below_a_folder_of_windows_is_refused_by_its_drive() {
    let refused = refuses_to_read_below(Path::new(r"C:\Users\me\a [draft]"));
    assert_eq!(refused.as_deref(), Some("Read(//c/Users/me/a [draft]/**)"));
    let held = below("Edit", Path::new(r"\\?\C:\Users\me\code"));
    assert_eq!(held.as_deref(), Some("Edit(//c/Users/me/code/**)"));
}
