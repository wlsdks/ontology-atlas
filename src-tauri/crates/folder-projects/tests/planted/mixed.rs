//! The mixed folder of `docs/research/2026-12-25-finding-projects-and-links.md`: one person's projects
//! among other people's, with the answer to each.

use folder_projects::{Facts, Look, Worked};

use crate::plant::{Planted, cloned, copied, days_ago, line, project, ticked, worked};

fn mixed() -> Planted {
    let planted = Planted::new();
    let mine = |name: &str, days: i64| {
        let log = [cloned(name, 400), line(name, days, "commit: mine")];
        planted.repository(name, &format!("git@example.com:me/{name}.git"), &log);
    };
    mine("shop-api", 0);
    mine("shop-web", 1);
    mine("notes-app", 3);
    mine("invoice", 9);
    mine("old-game", 130);
    mine("thesis", 210);
    // The main folder is old, and today's work is in a linked worktree beside it.
    mine("engine", 300);
    let today = [line("engine-fix", 0, "commit: today")];
    planted.file(
        "engine/.git/worktrees/engine-fix/logs/HEAD",
        &today.concat(),
    );
    planted.file(
        "engine-fix/.git",
        "gitdir: ../engine/.git/worktrees/engine-fix\n",
    );
    planted.file("engine-fix/main.rs", "fn main() {}");
    let later = [
        cloned("patched", 90),
        line("patched", 2, "commit: one of my own"),
        line("patched", 0, "pull: Fast-forward"),
    ];
    planted.repository("patched", "https://example.com/them/patched", &later);
    let pulled = [
        cloned("library", 200),
        line("library", 0, "pull: Fast-forward"),
    ];
    planted.repository("oss/library", "https://example.com/them/library", &pulled);
    let cleaned = [line("cleaned", 0, "pull: Fast-forward")];
    planted.repository("cleaned", "https://example.com/me/cleaned", &cleaned);
    planted.repository("fresh", "", &[]);
    planted.file("scripts/deploy.py", "");
    planted.file("meetings/monday.md", "# Monday");
    planted.folder("empty");
    planted
}

#[test]
fn each_project_of_a_mixed_folder_is_told_apart_by_its_own_log() {
    let found = mixed().found();
    for (name, says) in [
        ("shop-api", days_ago(0)),
        ("shop-web", days_ago(1)),
        ("notes-app", days_ago(3)),
        ("invoice", days_ago(9)),
        ("old-game", days_ago(130)),
        ("thesis", days_ago(210)),
        ("engine", days_ago(0)),
        ("patched", days_ago(2)),
        ("library", Worked::OnlyFetched),
        ("cleaned", Worked::Unknown),
        ("fresh", Worked::Unknown),
        ("scripts", Worked::Unknown),
    ] {
        assert_eq!(worked(&found, name), says, "{name}");
    }
    assert_eq!(found.projects.len(), 12, "{:?}", found.projects);
    let recent = [
        "engine",
        "invoice",
        "notes-app",
        "patched",
        "shop-api",
        "shop-web",
    ];
    assert_eq!(ticked(&found), recent);
}

#[test]
fn a_worktree_goes_into_its_repository_and_a_folder_without_git_is_a_guess() {
    let found = mixed().found();
    assert_eq!(project(&found, "engine").worktrees, 1);
    let scripts = project(&found, "scripts");
    assert!(!scripts.has_git);
    let is_python = matches!(
        scripts.facts,
        Facts::Read {
            language: Some("Python"),
            ..
        }
    );
    assert!(is_python, "{scripts:?}");
    assert_eq!(project(&found, "library").above, "oss");
}

#[test]
fn what_a_project_holds_is_no_project_of_its_own() {
    let planted = Planted::new();
    planted.repository("shop", "", &[cloned("shop", 1)]);
    planted.file("shop/services/cart/package.json", "{}");
    planted.repository("shop/hidden", "", &[cloned("hidden", 1)]);
    planted.file("shop/engine/.git", "gitdir: ../.git/modules/engine\n");
    planted.repository("tool/node_modules/dep", "", &[cloned("dep", 1)]);
    planted.file("tool/package.json", "{}");
    planted.file("tool/plugins/one/package.json", "{}");
    planted.repository("a/b/c/deep", "", &[cloned("deep", 1)]);
    let found = planted.found();
    let mut names: Vec<_> = found.projects.iter().map(|p| p.name.as_str()).collect();
    names.sort_unstable();
    assert_eq!(names, ["deep", "shop", "tool"]);
    assert!(!found.is_deeper);
}

#[test]
fn a_folder_below_the_fourth_is_told_and_not_looked_at() {
    let planted = Planted::new();
    planted.repository("one", "", &[]);
    planted.repository("two", "", &[]);
    planted.repository("a/b/c/d/five", "", &[]);
    let found = planted.found();
    assert_eq!(found.projects.len(), 2);
    assert!(found.is_deeper);
}

#[test]
fn a_repository_whose_worktrees_alone_are_here_is_one_project_by_the_name_of_a_folder_here() {
    let planted = Planted::new();
    let git = planted
        .top()
        .join("..")
        .join("elsewhere")
        .join("shop")
        .join(".git");
    let line_of = |name: &str| format!("gitdir: {}\n", git.join("worktrees").join(name).display());
    planted.file("fix/.git", &line_of("fix"));
    planted.file("idea/.git", &line_of("idea"));
    planted.repository("other", "", &[]);
    let found = planted.found();
    assert_eq!(found.projects.len(), 2);
    assert_eq!(project(&found, "fix").worktrees, 1);
}

#[test]
fn a_stray_build_file_above_projects_hides_none_of_them() {
    let planted = Planted::new();
    planted.file("work/package.json", "{}");
    planted.file("work/a/pyproject.toml", "");
    planted.file("work/a/plugin/package.json", "{}");
    planted.file("work/c/Cargo.toml", "");
    planted.repository("work/b", "", &[]);
    planted.repository("other", "", &[]);
    let found = planted.found();
    let mut names: Vec<_> = found.projects.iter().map(|p| p.name.as_str()).collect();
    names.sort_unstable();
    assert_eq!(names, ["a", "b", "c", "other"]);
    // The same one level up, in the picked folder itself.
    let look = planted.look_at("work");
    assert_eq!(
        look,
        Look::Whole,
        "one repository in a project is part of it"
    );
    planted.repository("work/d", "", &[]);
    let look = planted.look_at("work");
    let count = |look: &Look| match look {
        Look::Several { found } => found.projects.len(),
        _ => 0,
    };
    assert_eq!(count(&look), 4, "{look:?}");
    // A folder that is no project after all says that it goes deeper than a look.
    planted.file("deep/tool/package.json", "{}");
    planted.repository("deep/tool/b", "", &[]);
    planted.repository("deep/tool/x/y/z/five", "", &[]);
    let look = planted.look_at("deep");
    let is_told = matches!(&look, Look::Several { found } if found.is_deeper);
    assert!(is_told, "{look:?}");
}

#[test]
fn a_template_two_projects_share_makes_neither_a_copy_and_a_fork_is_one() {
    let planted = Planted::new();
    let remote = |name: &str, path: &str| {
        format!("[remote \"{name}\"]\n\turl = https://example.com/{path}\n")
    };
    let of = |name: &str, remotes: &str| {
        let log = [cloned(name, 9), line(name, 1, "commit: x")];
        planted.repository(name, "", &log);
        planted.file(&format!("{name}/.git/config"), remotes);
    };
    let template = remote("template", "team/template");
    of("svc-a", &(remote("origin", "team/a") + &template));
    of("svc-b", &(remote("origin", "team/b") + &template));
    assert_eq!(ticked(&planted.found()), ["svc-a", "svc-b"]);
    let upstream = remote("upstream", "team/a");
    of("z-fork", &(remote("origin", "me/a") + &upstream));
    let found = planted.found();
    let fork = copied(&found, &planted.at("z-fork"));
    assert_eq!(fork, Some("svc-a"));
}

#[test]
fn of_three_copies_the_one_worked_on_last_leads_and_alone_is_ticked() {
    let planted = Planted::new();
    let log = [cloned("me", 50), line("me", 2, "commit: a")];
    planted.repository("shop-api", "git@example.com:me/shop-api.git", &log);
    // Copied as a folder: the same first line, and its settings are gone.
    planted.repository("backup/shop-api", "", &log[..1]);
    let second = [cloned("again", 20), line("again", 5, "commit: b")];
    planted.repository("shop-api-2", "https://key@example.com/me/shop-api", &second);
    // A fork has an address of its own and the first one beside it.
    let fork = [cloned("fork", 20), line("fork", 4, "commit: c")];
    planted.repository("fork", "git@example.com:other/shop-api.git", &fork);
    let both = "[remote \"origin\"]\n\turl = git@example.com:other/shop-api.git\n[remote \"upstream\"]\n\turl = https://example.com/me/shop-api.git\n";
    planted.file("fork/.git/config", both);
    // Cloned from the folder beside it.
    let from_disk = planted.at("shop-api").to_string_lossy().into_owned();
    planted.repository("try", &from_disk, &[cloned("try", 3)]);
    planted.repository("unrelated", "git@example.com:me/unrelated.git", &[]);
    let found = planted.found();
    for copy in ["backup/shop-api", "shop-api-2", "fork", "try"] {
        assert_eq!(
            copied(&found, &planted.at(copy)),
            Some("shop-api"),
            "{copy}"
        );
    }
    assert_eq!(copied(&found, &planted.at("shop-api")), None);
    assert_eq!(copied(&found, &planted.at("unrelated")), None);
    assert_eq!(ticked(&found), ["shop-api"]);
}

#[test]
fn a_map_is_found_where_atlas_keeps_one() {
    let planted = Planted::new();
    planted.repository("with", "", &[]);
    planted.folder("with/docs/ontology/capabilities");
    planted.repository("without", "", &[]);
    planted.folder("without/docs");
    let found = planted.found();
    let has_map = |name| {
        matches!(
            project(&found, name).facts,
            Facts::Read { has_map: true, .. }
        )
    };
    assert!(has_map("with"));
    assert!(!has_map("without"));
}
