#![expect(clippy::disallowed_methods, reason = "a test makes its own folders")]

use std::fs;

use tempfile::TempDir;

use super::*;

fn folder(package: &str, beside: &[&str]) -> (TempDir, ProbeFolder) {
    let folder = tempfile::tempdir().unwrap();
    fs::write(folder.path().join(FILE), package).unwrap();
    for name in beside {
        fs::write(folder.path().join(name), "").unwrap();
    }
    let probe = ProbeFolder::open(folder.path()).unwrap();
    (folder, probe)
}

fn lines(package: &str, beside: &[&str]) -> Vec<String> {
    let (_folder, probe) = folder(package, beside);
    let commands = commands_of(&probe).into_iter();
    commands.map(|command| command.line).collect()
}

#[test]
fn the_scripts_a_person_starts_most_stand_first_and_three_at_most() {
    let package = r#"{ "packageManager": "pnpm@10.1.0", "scripts": {
        "build": "vite build", "acts": "x", "test:unit": "x", "test": "vitest", "predev": "x",
        "desktop:dev": "tauri dev", "prepare": "husky", "dev": "vite", "test:all": "x"
    } }"#;
    assert_eq!(
        lines(package, &["yarn.lock"]),
        ["pnpm dev", "pnpm desktop:dev", "pnpm test"]
    );
}

#[test]
fn the_checks_are_told_also_where_others_come_first() {
    let checks = |package: &str| {
        let (_folder, probe) = folder(package, &["pnpm-lock.yaml"]);
        let checks = checks_of(&probe).into_iter();
        checks.map(|command| command.line).collect::<Vec<_>>()
    };
    let scripts = r#"{ "scripts": { "dev": "x", "start": "x", "serve": "x", "lint": "x",
        "typecheck": "tsc", "test": "vitest" } }"#;
    assert_eq!(checks(scripts), ["pnpm test", "pnpm typecheck"]);
    let none = r#"{ "scripts": { "test": "echo \"Error: no test specified\" && exit 1" } }"#;
    assert_eq!(checks(none), [] as [&str; 0]);
}

#[test]
fn a_line_never_means_another_command_of_the_package_manager() {
    let package = r#"{ "scripts": { "dev": "x", "test": "x", "add": "x" } }"#;
    for (lock, line) in [
        ("pnpm-lock.yaml", ["pnpm dev", "pnpm test", "pnpm run add"]),
        ("yarn.lock", ["yarn dev", "yarn test", "yarn run add"]),
        ("bun.lock", ["bun run dev", "bun run test", "bun run add"]),
        (
            "package-lock.json",
            ["npm run dev", "npm test", "npm run add"],
        ),
    ] {
        assert_eq!(lines(package, &[lock]), line);
    }
}

#[test]
fn a_name_a_shell_could_read_as_more_is_left_out() {
    let names = [
        "a;b", "a b", "$(x)", "-x", "a\\nb", "`x`", "../x", "a&b", "", "é", "ok",
    ];
    let scripts = names.map(|name| format!(r#""{name}": "x""#)).join(",");
    let package = format!(r#"{{ "packageManager": "rm -rf@1", "scripts": {{ {scripts} }} }}"#);
    assert_eq!(lines(&package, &[]), ["npm run ok"]);
}

#[test]
fn a_file_that_is_not_what_it_should_be_gives_no_line() {
    let long = format!(
        r#"{{ "scripts": {{ "dev": "{}" }} }}"#,
        "x".repeat(1024 * 1024)
    );
    for package in [
        "",
        "{",
        "[]",
        r#"{ "scripts": [] }"#,
        r#"{ "scripts": { "dev": 1 } }"#,
        &long,
    ] {
        assert!(lines(package, &[]).is_empty());
    }
    #[cfg(unix)]
    {
        let (outside, _) = folder(r#"{ "scripts": { "dev": "x" } }"#, &[]);
        let inside = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path().join(FILE), inside.path().join(FILE)).unwrap();
        let probe = ProbeFolder::open(inside.path()).unwrap();
        assert!(commands_of(&probe).is_empty(), "a link is not followed");
    }
}

#[test]
fn a_script_is_shown_without_its_secrets_and_with_what_it_hides() {
    let token = "ghp_0123456789abcdefghijABCDEFGHIJ012345";
    let hidden = "vite \u{202e}x\u{200b}\u{1b}\nrm -r y";
    let parted = format!("vite {}\u{200b}{}", &token[..9], &token[9..]);
    let long = "x".repeat(LONGEST_TEXT + 1);
    for (script, expected) in [
        (hidden, "vite \\u{202e}x\\u{200b}\\u{1b}\\u{a}rm -r y"),
        (
            &format!("vite --port 3000 --token={token}"),
            "vite --port 3000 --token=",
        ),
        (&parted, MASK),
        (&long, &format!("{}…", &long[1..])),
    ] {
        let package = serde_json::json!({ "scripts": { "dev": script } }).to_string();
        let (_folder, probe) = folder(&package, &[]);
        let text = commands_of(&probe).remove(0).text;
        assert!(text.starts_with(expected), "{text}");
        assert!(!text.contains(&token[..9]), "{text}");
    }
}
