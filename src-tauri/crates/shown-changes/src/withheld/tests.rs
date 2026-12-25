use super::raw_diff::{DiffedFile, moved_names};
use super::{LOGIN_FILES, READERS, is_reached_without_links, is_secret_name, read_together};
use crate::test_support::Scratch;
use std::collections::BTreeSet;
use std::fs;

#[test]
fn only_a_name_that_says_secret_is_withheld() {
    for shown in [
        "a.md",
        "docs/.gitignore",
        ".editorconfig",
        ".codex/hooks.json",
        ".claude/agents/writer.md",
        ".obsidian/app.json",
        "docs/settings.xml",
        "notes.git/a.md",
    ] {
        assert!(!is_secret_name(shown), "{shown}");
    }
    for withheld in [
        ".env",
        "notes.git/.env",
        "notes.git/credentials/a.md",
        "credentials/.gitignore",
        ".mcp.json",
        ".cursor/mcp.json",
        ".codex/config.toml",
        ".docker/config.json",
        ".kube/Config",
        ".vault_pass",
        "vendor.git/config",
        "..\\.env",
    ] {
        assert!(is_secret_name(withheld), "{withheld}");
    }
}

#[test]
fn every_hidden_file_with_a_place_for_a_login_is_withheld() {
    let names = [
        ".mcp.json",
        ".claude.json",
        ".claude/settings.json",
        ".claude/settings.local.json",
        ".codex/config.toml",
        ".gemini/settings.json",
        ".docker/config.json",
        ".kube/config",
        ".config/gh/hosts.yml",
        ".yarnrc.yml",
        ".dev.vars",
        ".m2/settings.xml",
        ".gradle/gradle.properties",
        ".terraformrc",
        ".databrickscfg",
        ".my.cnf",
        ".secrets",
        ".secrets/production",
        ".vault-token",
        ".vault_pass",
        ".vault_pass.txt",
        ".git/config",
        ".git/FETCH_HEAD",
    ];
    let shown = |name: &&str| !is_secret_name(name) || !is_secret_name(&format!("app/{name}"));
    let shown: Vec<&str> = names.into_iter().filter(shown).collect();
    assert_eq!(shown, [""; 0]);
    let unnamed = |end: &&str| !names.iter().any(|name| name.to_lowercase().ends_with(end));
    let unnamed: Vec<&str> = LOGIN_FILES.into_iter().filter(unnamed).collect();
    assert_eq!(unnamed, [""; 0], "in the list and not here");
}

/// Past its limit Git pairs nothing and says nothing, so any new text could be the secret one.
#[test]
fn a_change_too_large_to_compare_withholds_every_new_text() {
    let file = |code: &str, name: String| DiffedFile {
        code: code.to_string(),
        old_mode: "100644".to_string(),
        new_mode: "100644".to_string(),
        old_id: "1".to_string(),
        new_id: "2".to_string(),
        names: vec![name],
    };
    let withheld = |count: usize, gone: &str| {
        let mut files = vec![file("D", gone.to_string()), file("M", "kept.md".into())];
        files.extend((1..count).map(|n| file("D", format!("old/{n}.md"))));
        files.extend((0..count).map(|n| file("A", format!("new/{n}.md"))));
        moved_names(&files, &BTreeSet::new()).len()
    };
    assert_eq!(withheld(1_001, ".env"), 1_002);
    assert_eq!(withheld(1_000, ".env"), 1);
    assert_eq!(withheld(1_001, "a.md"), 0);
}

/// Each answer is matched to its commit by place, so one lost would leave the last commits unasked.
#[test]
fn a_reader_that_stops_answers_for_all_it_was_given() {
    let items: Vec<usize> = (0..READERS * 3).collect();
    let read = read_together(&items, |item| {
        assert_ne!(*item, 4, "this reader stops");
        Ok(*item)
    });
    assert_eq!(read.len(), items.len());
    assert!(read[3..6].iter().all(Result::is_err));
    assert_eq!(read.last(), Some(&Ok(items.len() - 1)));
}

#[test]
fn a_name_that_steps_out_of_its_folder_leads_nowhere() {
    let scratch = Scratch::new("withheld-steps");
    let top = &scratch.work;
    fs::create_dir_all(top.join("folder")).unwrap();
    fs::write(top.join("folder/a.md"), "a\n").unwrap();
    let is_reached = |name: &str| is_reached_without_links(top, &top.join(name));
    assert!(is_reached("folder/a.md"));
    for out in [
        "../work/folder/a.md",
        "folder/../folder/a.md",
        "folder/..",
        "..",
        "/etc/hosts",
    ] {
        assert!(!is_reached(out), "{out}");
    }
}
