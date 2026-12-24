use super::*;
use crate::library::fixture_folder::discovery_cases;

#[test]
fn discovery_refuses_the_files_local_first_forbids_reading() {
    for name in [
        ".env",
        ".env.local",
        "id_rsa",
        "credentials.json",
        "credentials.csv",
        "server.pem",
        "api_key.txt",
        "client secrets.xlsx",
        "db_password.txt",
        "id_ed25519",
        "store.p12",
        ".hidden.pdf",
        "비밀번호.txt",
        "パスワード.xlsx",
        "密码.csv",
    ] {
        assert!(
            !discovery_accepts_file(name),
            "{name} must never be proposed as a candidate"
        );
    }
}

#[test]
fn discovery_accepts_ordinary_project_documents() {
    for name in [
        "Requirements.pdf",
        "quarter plan.docx",
        "numbers.xlsx",
        "notes.txt",
        "deck.pptx",
    ] {
        assert!(discovery_accepts_file(name), "{name} should be a candidate");
    }
}

#[test]
fn discovery_refuses_code_and_markdown() {
    for name in ["index.ts", "README.md", "Cargo.toml", "data.json"] {
        assert!(!discovery_accepts_file(name), "{name} is not a document");
    }
}

#[test]
fn the_shared_directory_table_holds_with_either_separator() {
    let cases = discovery_cases();
    for row in cases["directories"].as_array().unwrap() {
        let path = row["path"].as_str().unwrap();
        assert_eq!(
            discovery_accepts_directory(path),
            row["descends"].as_bool().unwrap(),
            "{path:?}"
        );
    }
}

/// Refused by the secret name itself: a format discovery does not know would refuse a bare
/// `id_rsa` even with that name taken off the list.
#[test]
fn the_shared_table_refuses_password_key_and_hidden_files_by_their_names() {
    let cases = discovery_cases();
    let names_refused_by = |rule: &str| -> Vec<String> {
        cases["files"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|row| row["rule"] == rule)
            .map(|row| {
                let path = row["path"].as_str().unwrap();
                path.rsplit('/').next().unwrap().to_string()
            })
            .collect()
    };
    let secrets = names_refused_by("credential");
    let hidden = names_refused_by("dotfile");
    assert!(!secrets.is_empty() && !hidden.is_empty());
    for name in secrets {
        assert_eq!(
            discovery_skip_reason(&name),
            Some(SkipReason::SecretName),
            "{name}"
        );
    }
    for name in hidden {
        assert!(
            name.starts_with('.') && !discovery_accepts_file(&name),
            "{name}"
        );
    }
}
