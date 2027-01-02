//! These tests drive the real Keep and Undo, which exist on macOS only.
#![cfg(target_os = "macos")]

use super::super::contract::{
    ConfigFs, EntryKind, KeepWrite, Kind, RecordingConfigFs, SystemConfigFs, WriteError,
};
use super::folders::{self, Machine};
use super::index::{self, Hold, MEMORY_INDEX};
use super::instructions;
use super::writes::{self, Pause};
use super::{normal_form, note};
use crate::test_folder::TestFolder;
use std::collections::BTreeMap;
use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

/// A fresh real-path folder; `/var` on macOS is a link, and the writes refuse links.
fn scratch(name: &str) -> PathBuf {
    TestFolder::canonical(name).until_the_test_ends()
}

fn sha(path: &Path) -> String {
    index::sha256_hex(&fs::read(path).unwrap())
}

fn file_names(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder).map_or_default(|entries| {
        entries
            .filter_map(Result::ok)
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect()
    });
    names.sort();
    names
}

/// A memory folder with `index` as its `MEMORY.md`, and an empty versions path beside it.
fn memory(name: &str, index: Option<&str>) -> (PathBuf, PathBuf) {
    let root = scratch(name);
    let folder = root.join("memory");
    fs::create_dir_all(&folder).unwrap();
    if let Some(index) = index {
        fs::write(folder.join(MEMORY_INDEX), index).unwrap();
    }
    (folder, root.join("app").join("versions"))
}

const INDEX: &str = "- [Build](build.md) — how to build\n- [빌드](빌드.md) — 한국어 메모\n";

// ---- Hangul ----

#[test]
fn hangul_composes_and_decomposes_and_leaves_other_text() {
    let composed = "메모 각 é a/b";
    let decomposed = normal_form::decompose(composed);
    assert_ne!(decomposed, composed);
    assert_eq!(decomposed.chars().count(), composed.chars().count() + 4);
    assert_eq!(normal_form::compose(&decomposed), composed);
    assert_eq!(normal_form::compose(composed), composed);
    assert_eq!(normal_form::compose("\u{1100}\u{1161}\u{11A8}"), "각");
}

// ---- The note and its line ----

#[test]
fn the_note_is_the_catalogues_text_in_the_apps_language() {
    let en = note::note_text(Kind::LongSession, "en").unwrap();
    assert_eq!(en.name, "New task, new session");
    let ko = note::note_text(Kind::LongSession, "ko-KR").unwrap();
    assert_eq!(ko.name, "새 작업은 새 세션에서");
    assert_eq!(note::note_text(Kind::LongSession, "fr").unwrap(), en);
    for kind in Kind::ALL {
        for locale in ["en", "ko", "ja", "zh"] {
            let text = note::note_text(kind, locale).unwrap();
            let contents = note::note_contents(&text);
            assert!(contents.starts_with("---\nname: "));
            assert!(contents.contains("\nmetadata:\n  type: feedback\n---\n\n"));
            assert!(contents.ends_with(&format!("{}\n", text.body)));
            let line = note::index_line(kind, &text);
            assert_eq!(
                line,
                format!(
                    "- [{}]({}) — {}",
                    text.name,
                    kind.note_file(),
                    text.description
                )
            );
            assert!(!line.contains('\n'));
            assert_eq!(note::bytes_added(kind, locale), Some(line.len() as u64 + 1));
        }
    }
}

/// A catalogue value the page's message formatter shows exactly as written: no argument, tag or
/// plural syntax, and no apostrophe that would open a quotation.
fn formats_as_written(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    !text.contains(['{', '}', '<', '>'])
        && chars.iter().enumerate().all(|(at, c)| {
            *c != '\'' || !matches!(chars.get(at + 1), Some('{' | '}' | '#' | '|' | '\''))
        })
}

/// `source` without its `//` and `/* */` comments, so a commented-out line can never count.
fn without_comments(source: &str) -> String {
    let mut out = String::with_capacity(source.len());
    let mut rest = source;
    while !rest.is_empty() {
        if let Some(after) = rest.strip_prefix("/*") {
            rest = after.find("*/").map_or("", |end| &after[end + 2..]);
        } else if let Some(after) = rest.strip_prefix("//") {
            rest = after.find('\n').map_or("", |end| &after[end..]);
        } else {
            let next = rest.chars().next().unwrap();
            out.push(next);
            rest = &rest[next.len_utf8()..];
        }
    }
    out
}

/// The entries of `const IMPROVE_RULE_KEY ... = { kind: 'rule', ... };` in Improve's TypeScript, by kind.
fn rule_key_table(source: &str) -> BTreeMap<String, String> {
    let code = without_comments(source);
    let declared = code
        .split("const IMPROVE_RULE_KEY")
        .nth(1)
        .expect("IMPROVE_RULE_KEY is declared");
    let body = declared
        .split_once("= {")
        .and_then(|(_, after)| after.split_once('}'))
        .expect("IMPROVE_RULE_KEY is an object literal")
        .0;
    body.split(',')
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
        .map(|entry| {
            let (kind, rule) = entry.split_once(':').expect("an entry is `kind: 'rule'`");
            (
                kind.trim().to_owned(),
                rule.trim().trim_matches('\'').to_owned(),
            )
        })
        .collect()
}

/// Improve quotes `rules.<key>.body` through the page's message formatter, by its own kind-to-rule
/// table, then presses Keep with the kind and the locale alone. The note Keep writes must end with
/// exactly that text in every kind and language.
#[test]
fn the_note_improve_quotes_is_the_note_keep_writes() {
    let table = include_str!("../../../../../../src/views/architecture/lib/improve-format.ts");
    let catalogues = [
        (
            "en",
            include_str!("../../../../../../messages/en/harnessImprove.json"),
        ),
        (
            "ko",
            include_str!("../../../../../../messages/ko/harnessImprove.json"),
        ),
        (
            "ja",
            include_str!("../../../../../../messages/ja/harnessImprove.json"),
        ),
        (
            "zh",
            include_str!("../../../../../../messages/zh/harnessImprove.json"),
        ),
    ];
    let expected: BTreeMap<String, String> = Kind::ALL
        .iter()
        .map(|kind| {
            let wire = serde_json::to_value(kind).unwrap();
            (
                wire.as_str().unwrap().to_owned(),
                kind.rule_key().to_owned(),
            )
        })
        .collect();
    assert_eq!(
        rule_key_table(table),
        expected,
        "Improve's IMPROVE_RULE_KEY is Rust's rule_key"
    );
    for (locale, catalogue) in catalogues {
        let catalogue: serde_json::Value = serde_json::from_str(catalogue).unwrap();
        for kind in Kind::ALL {
            let quoted = catalogue["rules"][kind.rule_key()]["body"]
                .as_str()
                .unwrap();
            assert!(
                formats_as_written(quoted),
                "rules.{}.body in {locale} would not show as written",
                kind.rule_key()
            );
            assert_eq!(note::note_text(kind, locale).unwrap().body, quoted);

            let (folder, versions) = memory(&format!("quoted-{locale}"), Some(INDEX));
            keep_now(&folder, &versions, kind, locale, false).unwrap();
            let written = fs::read_to_string(folder.join(kind.note_file())).unwrap();
            assert!(
                written.ends_with(&format!("\n\n{quoted}\n")),
                "{} in {locale} ends with the quoted note",
                kind.note_file()
            );
        }
    }
}

#[test]
fn appending_adds_a_line_ending_only_when_the_index_lacks_one() {
    assert_eq!(note::appended(b"", "x"), b"x\n");
    assert_eq!(note::appended(b"a\n", "x"), b"x\n");
    assert_eq!(note::appended(b"a", "x"), b"\nx\n");
}

// ---- Discovery ----

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
struct Home {
    home: PathBuf,
    config: PathBuf,
    machine: Machine,
}

fn home(name: &str) -> Home {
    let home = scratch(name);
    let config = home.join(".claude");
    fs::create_dir_all(config.join("projects")).unwrap();
    let machine = Machine {
        home: Some(home.clone()),
        managed: vec![home.join("managed").join("managed-settings.json")],
    };
    Home {
        home,
        config,
        machine,
    }
}

fn project_memory(home: &Home, repo: &str, notes: &[&str]) -> PathBuf {
    let folder = home
        .config
        .join("projects")
        .join(folders::folder_name(repo))
        .join("memory");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join(MEMORY_INDEX), INDEX).unwrap();
    for note in notes {
        fs::write(folder.join(note), "x").unwrap();
    }
    folder
}

#[test]
fn the_projects_folder_named_after_the_repository_is_found_with_its_notes() {
    let home = home("discover");
    let repo = "/Users/someone/dev/atlas";
    project_memory(&home, repo, &["a.md", "b.md", "not-a-note.txt"]);
    project_memory(&home, "/Users/someone/dev/other", &["c.md"]);

    let fs = RecordingConfigFs::new();
    let found = folders::discover_in(&fs, &home.config, Path::new(repo), &home.machine).folders;
    assert_eq!(found.len(), 1);
    assert_eq!(
        found[0].path,
        "~/.claude/projects/-Users-someone-dev-atlas/memory"
    );
    assert_eq!(found[0].notes, 2);
    assert_eq!(found[0].id.len(), 16);
    assert!(found[0].changed_at_ms.is_some_and(|at| at > 0));
    assert!(!found[0].chosen);
    assert_eq!(
        folders::expand_shown(&found[0].path, Some(&home.home)),
        home.config.join("projects/-Users-someone-dev-atlas/memory")
    );
    assert!(fs.opened().iter().all(|path| path.starts_with(&home.home)));
    assert!(!fs.touched_below(&home.config.join("projects/-Users-someone-dev-other")));
}

#[test]
fn a_korean_repository_path_is_found_in_either_form() {
    let home = home("hangul-path");
    let composed = "/Users/someone/문서/atlas";
    let decomposed = normal_form::decompose(composed);
    assert_ne!(
        folders::folder_name(composed),
        folders::folder_name(&decomposed)
    );
    project_memory(&home, &decomposed, &["a.md"]);

    let found = folders::discover_in(
        &SystemConfigFs,
        &home.config,
        Path::new(composed),
        &home.machine,
    )
    .folders;
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].notes, 1);
}

#[test]
fn a_cut_name_matches_each_folder_that_begins_with_it() {
    let home = home("cut-name");
    let repo = format!("/{}", "a".repeat(240));
    let cut = &folders::folder_name(&repo)[..200];
    let folder = home
        .config
        .join("projects")
        .join(format!("{cut}-1x2y"))
        .join("memory");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("n.md"), "x").unwrap();

    let found = folders::discover_in(
        &SystemConfigFs,
        &home.config,
        Path::new(&repo),
        &home.machine,
    )
    .folders;
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].notes, 1);
}

#[test]
fn a_linked_memory_or_project_folder_is_never_followed() {
    let home = home("linked");
    let elsewhere = home.home.join("elsewhere");
    fs::create_dir_all(&elsewhere).unwrap();
    fs::write(elsewhere.join("n.md"), "x").unwrap();
    let project = home
        .config
        .join("projects")
        .join(folders::folder_name("/r"));
    fs::create_dir_all(&project).unwrap();
    symlink(&elsewhere, project.join("memory")).unwrap();
    symlink(
        &elsewhere,
        home.config
            .join("projects")
            .join(folders::folder_name("/s")),
    )
    .unwrap();

    for repo in ["/r", "/s"] {
        let fs = RecordingConfigFs::new();
        let found = folders::discover_in(&fs, &home.config, Path::new(repo), &home.machine).folders;
        assert!(found.is_empty());
        assert!(!fs.touched_below(&elsewhere));
    }
}

#[cfg(unix)]
#[test]
fn a_place_that_cannot_be_read_is_told_and_one_that_is_not_there_is_not() {
    use std::os::unix::fs::PermissionsExt;
    let home = home("unread-place");
    let repo = Path::new("/r");
    let find = || folders::discover_in(&SystemConfigFs, &home.config, repo, &home.machine);
    assert_eq!(find().looked, folders::Looked::Everywhere, "nothing yet");
    project_memory(&home, "/r", &["a.md"]);
    let found = find();
    assert_eq!(found.looked, folders::Looked::Everywhere);
    assert_eq!(found.folders.len(), 1);

    let set = |path: &Path, mode| {
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
    };
    let projects = home.config.join("projects");
    for shut in [home.config.clone(), projects.clone(), projects.join("-r")] {
        set(&shut, 0o000);
        let found = find();
        set(&shut, 0o700);
        assert!(found.folders.is_empty(), "{}", shut.display());
        assert_eq!(found.looked, folders::Looked::NotEverywhere);
    }
}

#[test]
fn auto_memory_directory_comes_from_user_or_managed_settings_never_project_or_local() {
    let home = home("auto-memory");
    let repo = home.home.join("repo");
    fs::create_dir_all(repo.join(".claude")).unwrap();
    let user_dir = home.home.join("user-memory");
    let managed_dir = home.home.join("managed-memory");
    let project_dir = home.home.join("project-memory");
    for dir in [&user_dir, &managed_dir, &project_dir] {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join("n.md"), "x").unwrap();
    }
    let setting = |path: &Path| format!("{{\"autoMemoryDirectory\": \"{}\"}}", path.display());
    fs::write(repo.join(".claude/settings.json"), setting(&project_dir)).unwrap();
    fs::write(
        repo.join(".claude/settings.local.json"),
        setting(&project_dir),
    )
    .unwrap();
    fs::write(
        home.config.join("settings.local.json"),
        setting(&project_dir),
    )
    .unwrap();
    project_memory(&home, &repo.to_string_lossy(), &["default.md"]);

    let found = |fs: &dyn ConfigFs| {
        folders::discover_in(fs, &home.config, &repo, &home.machine)
            .folders
            .into_iter()
            .map(|folder| folder.path)
            .collect::<Vec<_>>()
    };
    let fs = RecordingConfigFs::new();
    assert_eq!(found(&fs).len(), 1);
    assert!(found(&fs)[0].starts_with("~/.claude/projects/"));
    assert!(!fs.touched_below(&repo));
    assert!(!fs.touched_below(&project_dir));

    fs::write(
        home.config.join("settings.json"),
        "{\"autoMemoryDirectory\": \"~/user-memory\"}",
    )
    .unwrap();
    assert_eq!(found(&SystemConfigFs), vec![String::from("~/user-memory")]);

    fs::create_dir_all(home.home.join("managed")).unwrap();
    fs::write(&home.machine.managed[0], setting(&managed_dir)).unwrap();
    assert_eq!(
        found(&SystemConfigFs),
        vec![String::from("~/managed-memory")]
    );
}

#[test]
fn managed_settings_and_claudes_retention_are_read_managed_first() {
    let home = home("managed");
    assert!(!folders::managed_in(&SystemConfigFs, &home.machine));
    assert_eq!(
        folders::cleanup_days_in(&SystemConfigFs, &home.config, &home.machine),
        None
    );

    fs::write(
        home.config.join("settings.json"),
        "{\"cleanupPeriodDays\": 7}",
    )
    .unwrap();
    assert_eq!(
        folders::cleanup_days_in(&SystemConfigFs, &home.config, &home.machine),
        Some(7)
    );
    fs::create_dir_all(home.home.join("managed")).unwrap();
    fs::write(&home.machine.managed[0], "{\"cleanupPeriodDays\": 30}").unwrap();
    assert!(folders::managed_in(&SystemConfigFs, &home.machine));
    assert_eq!(
        folders::cleanup_days_in(&SystemConfigFs, &home.config, &home.machine),
        Some(30)
    );
}

#[test]
fn config_homes_add_the_configured_folder_and_profile_homes_once() {
    let home = home("homes");
    let profiles = machine_calls::terminal_profiles::TERMINAL_PROFILE_ROOT
        .iter()
        .fold(home.home.clone(), |path, part| path.join(part));
    fs::create_dir_all(profiles.join("b/home")).unwrap();
    fs::create_dir_all(profiles.join("a/home")).unwrap();
    fs::create_dir_all(profiles.join("no-home")).unwrap();

    let homes = folders::config_homes_from(&SystemConfigFs, &home.home, Some(home.config.clone()));
    assert_eq!(
        homes,
        vec![
            home.config.clone(),
            profiles.join("a/home"),
            profiles.join("b/home")
        ]
    );
    let relative = folders::config_homes_from(&SystemConfigFs, &home.home, Some("rel".into()));
    assert!(!relative.contains(&PathBuf::from("rel")));
}

// ---- Index facts and holds ----

#[test]
fn either_note_of_one_cause_holds_both_kinds() {
    for (written, twin) in [
        ("atlas-repeat-command.md", Kind::WaitTurns),
        ("atlas-wait-turns.md", Kind::RepeatCommand),
    ] {
        let (folder, _) = memory(&format!("cause-{twin:?}"), Some(INDEX));
        let held = |kind| index::hold(&SystemConfigFs, &folder, kind, "en").unwrap();
        assert_eq!(held(twin), None);
        fs::write(folder.join(written), "kept").unwrap();
        assert_eq!(
            held(twin),
            Some(Hold::NoteExists),
            "{written} holds {twin:?}"
        );
        assert_eq!(
            held(Kind::Overlap),
            None,
            "a kind of another cause still shows"
        );
    }
}

#[test]
fn index_facts_count_lines_bytes_and_hash() {
    let (folder, _) = memory("facts", Some("a\nb"));
    let facts = index::index_facts(&SystemConfigFs, &folder)
        .unwrap()
        .unwrap();
    assert_eq!(facts.lines, 2);
    assert_eq!(facts.bytes, 3);
    assert_eq!(facts.sha256, index::sha256_hex(b"a\nb"));
    assert!(!facts.ends_with_newline);
    let (empty, _) = memory("no-index", None);
    assert_eq!(index::index_facts(&SystemConfigFs, &empty).unwrap(), None);
}

#[test]
fn a_kind_is_held_by_its_note_in_any_form_or_the_load_limit() {
    let (folder, _) = memory("hold", Some(INDEX));
    let held = |kind| index::hold(&SystemConfigFs, &folder, kind, "en").unwrap();
    assert_eq!(held(Kind::LongSession), None);

    fs::write(folder.join("atlas-long-session.md"), "mine").unwrap();
    symlink("/nowhere", folder.join("atlas-big-output.md")).unwrap();
    fs::create_dir(folder.join("ATLAS-Long-Call.md")).unwrap();
    assert_eq!(held(Kind::LongSession), Some(Hold::NoteExists));
    assert_eq!(held(Kind::BigOutput), Some(Hold::NoteExists));
    assert_eq!(held(Kind::LongCall), Some(Hold::NoteExists));

    let full = "- x\n".repeat(199);
    fs::write(folder.join(MEMORY_INDEX), &full).unwrap();
    assert_eq!(
        held(Kind::RepeatCommand),
        Some(Hold::OverLimit {
            lines: 199,
            bytes: full.len() as u64
        })
    );
    fs::write(folder.join(MEMORY_INDEX), "- x\n".repeat(198)).unwrap();
    assert_eq!(held(Kind::RepeatCommand), None);
    let line = note::bytes_added(Kind::RepeatCommand, "en").unwrap();
    let wide = "x".repeat(usize::try_from(index::INDEX_BYTE_LIMIT - line).unwrap() - 2) + "\n";
    fs::write(folder.join(MEMORY_INDEX), &wide).unwrap();
    assert_eq!(held(Kind::RepeatCommand), None);
    fs::write(folder.join(MEMORY_INDEX), format!("x{wide}")).unwrap();
    assert!(matches!(
        held(Kind::RepeatCommand),
        Some(Hold::OverLimit { .. })
    ));
}

// ---- Keep ----

static INDEX_SHA: std::sync::LazyLock<String> =
    std::sync::LazyLock::new(|| index::sha256_hex(INDEX.as_bytes()));

/// The SHA-256 of `folder`'s index as it is now, as a check would have read it.
fn index_sha(folder: &Path) -> Option<String> {
    fs::read(folder.join(MEMORY_INDEX))
        .ok()
        .map(|bytes| index::sha256_hex(&bytes))
}

/// Keep over the index as it is now: the check read this very file.
fn keep_now(
    folder: &Path,
    versions: &Path,
    kind: Kind,
    locale: &str,
    managed: bool,
) -> Result<KeepWrite, WriteError> {
    super::keep(
        folder,
        versions,
        kind,
        locale,
        managed,
        index_sha(folder).as_deref(),
    )
}

#[test]
fn keep_refuses_an_index_other_than_the_one_the_check_read_before_any_write() {
    let (folder, versions) = memory("keep-stale", Some(INDEX));
    let stale = index::sha256_hex(b"what the check read\n");
    let absent: Option<&str> = None;
    for read in [Some(stale.as_str()), absent] {
        assert_eq!(
            super::keep(&folder, &versions, Kind::LongSession, "en", false, read),
            Err(WriteError::ChangedSince)
        );
    }
    let (empty, empty_versions) = memory("keep-appeared", None);
    fs::write(empty.join(MEMORY_INDEX), "appeared\n").unwrap();
    assert_eq!(
        super::keep(
            &empty,
            &empty_versions,
            Kind::LongSession,
            "en",
            false,
            None
        ),
        Err(WriteError::ChangedSince)
    );
    for (folder, versions, index) in [
        (&folder, &versions, INDEX),
        (&empty, &empty_versions, "appeared\n"),
    ] {
        assert_eq!(
            fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
            index
        );
        assert_eq!(file_names(folder), vec!["MEMORY.md"]);
        assert!(!versions.exists());
    }
}

fn versions_list(versions: &Path) -> Vec<String> {
    file_names(versions)
}

#[test]
fn keep_creates_the_note_and_appends_one_index_line_in_english_and_korean() {
    for (locale, name) in [
        ("en", "Read only the part you need"),
        ("ko", "필요한 부분만 읽기"),
    ] {
        let (folder, versions) = memory(&format!("keep-{locale}"), Some(INDEX));
        let write = keep_now(&folder, &versions, Kind::BigOutput, locale, false).unwrap();

        let text = note::note_text(Kind::BigOutput, locale).unwrap();
        let note_bytes = fs::read_to_string(folder.join("atlas-big-output.md")).unwrap();
        assert_eq!(note_bytes, note::note_contents(&text));
        assert!(note_bytes.contains(&format!("name: {name}\n")));
        let line = note::index_line(Kind::BigOutput, &text);
        assert_eq!(
            fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
            format!("{INDEX}{line}\n")
        );
        assert_eq!(write.index_line, line);
        assert_eq!(write.note_file, "atlas-big-output.md");
        assert_eq!(write.note_sha256, index::sha256_hex(note_bytes.as_bytes()));
        assert_eq!(write.bytes_added, line.len() as u64 + 1);
        assert_eq!(write.memory_folder, folder);
        assert_eq!(
            fs::read_to_string(versions.join(&write.index_version)).unwrap(),
            INDEX
        );
        assert_eq!(
            file_names(&folder),
            vec!["MEMORY.md", "atlas-big-output.md"]
        );
    }
}

#[test]
fn keep_holds_an_existing_note_file_or_link_and_writes_nothing() {
    let (folder, versions) = memory("keep-exists", Some(INDEX));
    fs::write(folder.join("atlas-long-call.md"), "the person's own").unwrap();
    symlink("/nowhere", folder.join("atlas-big-output.md")).unwrap();
    let before = sha(&folder.join(MEMORY_INDEX));
    for kind in [Kind::LongCall, Kind::BigOutput] {
        assert_eq!(
            keep_now(&folder, &versions, kind, "en", false),
            Err(WriteError::Held)
        );
    }
    assert_eq!(sha(&folder.join(MEMORY_INDEX)), before);
    assert_eq!(
        fs::read_to_string(folder.join("atlas-long-call.md")).unwrap(),
        "the person's own"
    );
    assert!(versions_list(&versions).is_empty());
}

#[test]
fn keep_holds_an_index_at_199_lines_and_refuses_under_managed_settings() {
    let full = "- x\n".repeat(199);
    let (folder, versions) = memory("keep-full", Some(&full));
    assert_eq!(
        keep_now(&folder, &versions, Kind::LongSession, "en", false),
        Err(WriteError::Held)
    );
    let (other, other_versions) = memory("keep-managed", Some(INDEX));
    assert_eq!(
        keep_now(&other, &other_versions, Kind::LongSession, "en", true),
        Err(WriteError::Managed)
    );
    for (folder, index) in [(&folder, full.as_str()), (&other, INDEX)] {
        assert_eq!(
            fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
            index
        );
        assert_eq!(file_names(folder), vec!["MEMORY.md"]);
    }
}

struct EditIndex(PathBuf);
impl Pause for EditIndex {
    fn between_note_and_index(&mut self) {
        let mut text = fs::read_to_string(&self.0).unwrap();
        text.push_str("- [Claude](claude.md) — written meanwhile\n");
        fs::write(&self.0, text).unwrap();
    }
}

#[test]
fn an_index_changed_between_the_note_and_the_line_ends_with_both_files_as_before() {
    let (folder, versions) = memory("keep-raced", Some(INDEX));
    let index_path = folder.join(MEMORY_INDEX);
    let result = writes::keep_with(
        &folder,
        &versions,
        Kind::WideSubagent,
        "en",
        false,
        Some(INDEX_SHA.as_str()),
        &mut EditIndex(index_path.clone()),
    );
    assert_eq!(result, Err(WriteError::ChangedSince));
    assert_eq!(
        fs::read_to_string(&index_path).unwrap(),
        format!("{INDEX}- [Claude](claude.md) — written meanwhile\n")
    );
    assert_eq!(file_names(&folder), vec!["MEMORY.md"]);
    assert!(
        versions_list(&versions)
            .iter()
            .any(|name| name.ends_with("-atlas-wide-subagent.md"))
    );
}

struct EditNoteAndIndex(PathBuf);
impl Pause for EditNoteAndIndex {
    fn between_note_and_index(&mut self) {
        fs::write(self.0.join("atlas-wide-subagent.md"), "edited at once").unwrap();
        fs::write(self.0.join(MEMORY_INDEX), "changed\n").unwrap();
    }
}

#[test]
fn a_rollback_never_moves_a_note_the_person_edited() {
    let (folder, versions) = memory("keep-raced-edit", Some(INDEX));
    let result = writes::keep_with(
        &folder,
        &versions,
        Kind::WideSubagent,
        "en",
        false,
        Some(INDEX_SHA.as_str()),
        &mut EditNoteAndIndex(folder.clone()),
    );
    assert_eq!(result, Err(WriteError::NoteEdited));
    assert_eq!(
        fs::read_to_string(folder.join("atlas-wide-subagent.md")).unwrap(),
        "edited at once"
    );
    assert_eq!(
        fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
        "changed\n"
    );
}

#[test]
fn keep_refuses_a_linked_memory_folder() {
    let (folder, versions) = memory("keep-linked", Some(INDEX));
    let link = folder.parent().unwrap().join("linked");
    symlink(&folder, &link).unwrap();
    assert_eq!(
        keep_now(&link, &versions, Kind::LongSession, "en", false),
        Err(WriteError::WriteFailed)
    );
    assert_eq!(file_names(&folder), vec!["MEMORY.md"]);
}

// ---- Undo ----

fn restarted(write: &KeepWrite) -> KeepWrite {
    serde_json::from_str(&serde_json::to_string(write).unwrap()).unwrap()
}

#[test]
fn undo_leaves_both_files_byte_identical_also_after_a_restart() {
    for (name, index) in [
        ("plain", Some(INDEX)),
        ("no-final-newline", Some("- [A](a.md) — a")),
        ("no-index", None),
    ] {
        let (folder, versions) = memory(&format!("undo-{name}"), index);
        let before = file_names(&folder);
        let write = keep_now(&folder, &versions, Kind::LongCall, "ko", false).unwrap();
        super::undo_reporting(&restarted(&write), &versions)
            .result
            .unwrap();

        assert_eq!(file_names(&folder), before, "{name}");
        if let Some(index) = index {
            assert_eq!(
                fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
                index
            );
        }
        let kept: Vec<String> = versions_list(&versions)
            .into_iter()
            .filter(|version| version.ends_with("-atlas-long-call.md"))
            .collect();
        assert_eq!(kept.len(), 1, "{name}");
        assert_eq!(
            index::sha256_hex(&fs::read(versions.join(&kept[0])).unwrap()),
            write.note_sha256
        );
    }
}

#[test]
fn the_shared_machine_notes_keep_their_catalogue_text_and_undo_byte_identical() {
    for (kind, locale, name) in [
        (Kind::WaitTurns, "en", "Wait for one notice"),
        (Kind::WaitTurns, "ko", "알림 한 번으로 기다리기"),
        (Kind::Overlap, "en", "Take turns on heavy commands"),
        (Kind::Overlap, "ko", "무거운 명령은 차례대로"),
    ] {
        let (folder, versions) = memory(&format!("shared-{kind:?}-{locale}"), Some(INDEX));
        let before = file_names(&folder);
        let write = keep_now(&folder, &versions, kind, locale, false).unwrap();
        let text = note::note_text(kind, locale).unwrap();
        assert_eq!(text.name, name, "{kind:?} {locale}");
        assert_eq!(
            fs::read_to_string(folder.join(kind.note_file())).unwrap(),
            note::note_contents(&text)
        );
        super::undo_reporting(&restarted(&write), &versions)
            .result
            .unwrap();
        assert_eq!(file_names(&folder), before, "{kind:?} {locale}");
        assert_eq!(
            fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
            INDEX
        );
    }
}

#[test]
fn undo_removes_only_atlass_line_when_others_were_added_after_it() {
    let (folder, versions) = memory("undo-later-lines", Some(INDEX));
    let write = keep_now(&folder, &versions, Kind::LongSession, "en", false).unwrap();
    let index_path = folder.join(MEMORY_INDEX);
    let mut text = fs::read_to_string(&index_path).unwrap();
    text.push_str("- [Later](later.md) — added after\n");
    fs::write(&index_path, &text).unwrap();

    super::undo_reporting(&write, &versions).result.unwrap();
    assert_eq!(
        fs::read_to_string(&index_path).unwrap(),
        format!("{INDEX}- [Later](later.md) — added after\n")
    );
}

#[test]
fn undo_finds_a_korean_line_saved_back_decomposed() {
    let (folder, versions) = memory("undo-nfd", Some(INDEX));
    let write = keep_now(&folder, &versions, Kind::LongSession, "ko", false).unwrap();
    let index_path = folder.join(MEMORY_INDEX);
    let decomposed = normal_form::decompose(&fs::read_to_string(&index_path).unwrap());
    fs::write(&index_path, &decomposed).unwrap();

    super::undo_reporting(&write, &versions).result.unwrap();
    assert_eq!(
        fs::read_to_string(&index_path).unwrap(),
        normal_form::decompose(INDEX)
    );
}

#[test]
fn undo_of_an_edited_note_removes_only_the_line_and_says_so() {
    let (folder, versions) = memory("undo-edited", Some(INDEX));
    let write = keep_now(&folder, &versions, Kind::RepeatCommand, "en", false).unwrap();
    let note_path = folder.join("atlas-repeat-command.md");
    fs::write(&note_path, "my own words now").unwrap();
    let edited = sha(&note_path);

    assert_eq!(
        super::undo_reporting(&write, &versions).result,
        Err(WriteError::NoteEdited)
    );
    assert_eq!(
        fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
        INDEX
    );
    assert_eq!(sha(&note_path), edited);
}

#[test]
fn undo_without_atlass_line_changes_nothing() {
    let (folder, versions) = memory("undo-line-gone", Some(INDEX));
    let write = keep_now(&folder, &versions, Kind::LongSession, "en", false).unwrap();
    fs::write(folder.join(MEMORY_INDEX), "rewritten by hand\n").unwrap();
    let note = sha(&folder.join("atlas-long-session.md"));

    assert_eq!(
        super::undo_reporting(&write, &versions).result,
        Err(WriteError::UndoChanged)
    );
    assert_eq!(
        fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
        "rewritten by hand\n"
    );
    assert_eq!(sha(&folder.join("atlas-long-session.md")), note);
}

#[test]
fn a_newer_saved_version_is_kept_as_it_is() {
    let root = scratch("prune-newer");
    let versions = root.join("versions");
    fs::create_dir_all(&versions).unwrap();
    let day = 24 * 60 * 60 * 1000_u64;
    let now = 20_000 * day;
    let old = now - 91 * day;
    let mut newer = vec![
        format!("2-{old}-0-MEMORY.md"),
        format!("{old}-0-MEMORY.md.zst"),
        format!("{old}-0-rules-MEMORY.md"),
        format!("{old}-MEMORY.md"),
        format!("{old}-4f2a-MEMORY.md"),
        format!("{old}-900-MEMORY.md"),
        format!("{old}-0-atlas-a-kind-of-the-future.md"),
    ];
    let own = [
        format!("{old}-0-MEMORY.md"),
        format!("{old}-3-atlas-long-session.md"),
    ];
    for name in newer.iter().chain(&own) {
        fs::write(versions.join(name), "x").unwrap();
    }
    writes::prune_versions(&versions, now);
    newer.sort();
    assert_eq!(file_names(&versions), newer);
}

#[test]
fn versions_older_than_ninety_days_are_pruned() {
    let root = scratch("prune");
    let versions = root.join("versions");
    fs::create_dir_all(&versions).unwrap();
    let now = 200 * 24 * 60 * 60 * 1000_u64;
    let day = 24 * 60 * 60 * 1000_u64;
    let old = format!("{}-0-MEMORY.md", now - 91 * day);
    let recent = format!("{}-0-MEMORY.md", now - 89 * day);
    for name in [&old, &recent, &String::from("unnamed.md")] {
        fs::write(versions.join(name), "x").unwrap();
    }
    writes::prune_versions(&versions, now);
    let mut expected = vec![recent, String::from("unnamed.md")];
    expected.sort();
    assert_eq!(file_names(&versions), expected);
}

// ---- Instruction bytes ----

#[derive(serde::Deserialize)]
struct Fixture {
    cases: Vec<Case>,
}

#[derive(serde::Deserialize)]
struct Case {
    name: String,
    files: std::collections::BTreeMap<String, String>,
    #[serde(default)]
    links: std::collections::BTreeMap<String, String>,
    expected: Option<u64>,
}

fn fixture() -> Fixture {
    serde_json::from_str(include_str!("fixtures/instruction-bytes.json")).unwrap()
}

#[test]
fn instruction_bytes_read_from_disk_match_the_shared_fixture() {
    test_folder::allow_names_windows_cannot_have();
    for (number, case) in fixture().cases.into_iter().enumerate() {
        let root = scratch(&format!("instructions-{number}"));
        for (path, text) in &case.files {
            let path = root.join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        for (path, target) in &case.links {
            let path = root.join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            symlink(root.join(target), path).unwrap();
        }
        assert_eq!(
            instructions::instruction_bytes(&SystemConfigFs, &root),
            case.expected,
            "{}",
            case.name
        );
    }
}

#[test]
fn a_linked_claude_md_counts_only_when_its_target_is_inside_the_repository() {
    let root = scratch("instructions-link");
    let repo = root.join("repo");
    fs::create_dir_all(&repo).unwrap();
    fs::write(repo.join("AGENTS.md"), "inside\n").unwrap();
    fs::write(root.join("outside.md"), "outside\n").unwrap();
    symlink(repo.join("AGENTS.md"), repo.join("CLAUDE.md")).unwrap();
    assert_eq!(
        instructions::instruction_bytes(&SystemConfigFs, &repo),
        Some(7)
    );
    fs::remove_file(repo.join("CLAUDE.md")).unwrap();
    symlink(root.join("outside.md"), repo.join("CLAUDE.md")).unwrap();
    assert_eq!(
        instructions::instruction_bytes(&SystemConfigFs, &repo),
        None
    );
    assert_eq!(
        SystemConfigFs
            .metadata(&repo.join("CLAUDE.md"))
            .unwrap()
            .kind,
        EntryKind::Link
    );
}

#[test]
fn a_rule_with_a_denied_name_or_text_that_is_not_utf8_is_not_read() {
    let root = scratch("instructions-skipped");
    fs::create_dir_all(root.join(".claude/rules")).unwrap();
    fs::write(root.join("CLAUDE.md"), "x\n").unwrap();
    fs::write(root.join(".claude/rules/credentials.md"), "secret\n").unwrap();
    fs::write(root.join(".claude/rules/latin1.md"), b"caf\xe9\n").unwrap();
    assert_eq!(
        instructions::instruction_bytes(&SystemConfigFs, &root),
        Some(2)
    );
}

// ---- Real paths ----

#[test]
fn a_linked_config_home_is_found_and_kept_at_its_real_path() {
    let home = home("linked-home");
    let real = home.home.join("claude-real");
    fs::rename(&home.config, &real).unwrap();
    symlink(&real, &home.config).unwrap();
    let repo = "/Users/someone/dev/atlas";
    let memory_folder = real
        .join("projects")
        .join(folders::folder_name(repo))
        .join("memory");
    fs::create_dir_all(&memory_folder).unwrap();
    fs::write(memory_folder.join(MEMORY_INDEX), INDEX).unwrap();

    let found = folders::discover_in(
        &SystemConfigFs,
        &home.config,
        Path::new(repo),
        &home.machine,
    )
    .folders;
    assert_eq!(found.len(), 1);
    let path = folders::expand_shown(&found[0].path, Some(&home.home));
    assert_eq!(path, memory_folder);
    let versions = home.home.join("app/versions");
    keep_now(&path, &versions, Kind::LongCall, "en", false).unwrap();
    assert!(memory_folder.join("atlas-long-call.md").is_file());
}

#[test]
fn a_linked_auto_memory_directory_is_kept_at_its_real_path() {
    let home = home("linked-auto");
    let real = home.home.join("memory-real");
    fs::create_dir_all(&real).unwrap();
    fs::write(real.join(MEMORY_INDEX), INDEX).unwrap();
    symlink(&real, home.home.join("memory-link")).unwrap();
    fs::write(
        home.config.join("settings.json"),
        "{\"autoMemoryDirectory\": \"~/memory-link\"}",
    )
    .unwrap();

    let found = folders::discover_in(
        &SystemConfigFs,
        &home.config,
        Path::new("/r"),
        &home.machine,
    )
    .folders;
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].path, "~/memory-real");
    let versions = home.home.join("app/versions");
    keep_now(&real, &versions, Kind::LongCall, "en", false).unwrap();
}

// ---- Races and refusals ----

struct EditNoteBeforeRetire(PathBuf);
impl Pause for EditNoteBeforeRetire {
    fn between_hash_and_retire(&mut self) {
        if self.0.exists() {
            fs::write(&self.0, "edited in the gap").unwrap();
        }
    }
}

#[test]
fn a_note_edited_between_its_hash_and_its_move_is_sent_back_and_reported() {
    let (folder, versions) = memory("undo-gap", Some(INDEX));
    let write = keep_now(&folder, &versions, Kind::BigOutput, "en", false).unwrap();
    let note = folder.join("atlas-big-output.md");

    let result =
        writes::undo_reporting_with(&write, &versions, &mut EditNoteBeforeRetire(note.clone()))
            .result;
    assert_eq!(result, Err(WriteError::NoteEdited));
    assert_eq!(fs::read_to_string(&note).unwrap(), "edited in the gap");
    assert_eq!(
        fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
        INDEX
    );
    assert!(
        !versions_list(&versions)
            .iter()
            .any(|name| name.ends_with("-atlas-big-output.md"))
    );
}

struct ChangeIndexAndLockVersions(PathBuf, PathBuf);
impl Pause for ChangeIndexAndLockVersions {
    fn between_note_and_index(&mut self) {
        use std::os::unix::fs::PermissionsExt;
        fs::write(self.0.join(MEMORY_INDEX), "changed\n").unwrap();
        fs::set_permissions(&self.1, fs::Permissions::from_mode(0o500)).unwrap();
    }
}

#[test]
fn a_rollback_that_cannot_move_the_note_reports_a_failed_write() {
    use std::os::unix::fs::PermissionsExt;
    let (folder, versions) = memory("keep-stuck", Some(INDEX));
    let result = writes::keep_with(
        &folder,
        &versions,
        Kind::LongCall,
        "en",
        false,
        Some(INDEX_SHA.as_str()),
        &mut ChangeIndexAndLockVersions(folder.clone(), versions.clone()),
    );
    fs::set_permissions(&versions, fs::Permissions::from_mode(0o700)).unwrap();
    assert_eq!(result, Err(WriteError::WriteFailed));
    assert!(folder.join("atlas-long-call.md").is_file());
    assert_eq!(
        fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
        "changed\n"
    );
}

#[test]
fn undo_moves_only_one_of_the_five_note_names() {
    let (folder, versions) = memory("undo-names", Some(INDEX));
    let write = keep_now(&folder, &versions, Kind::LongSession, "en", false).unwrap();
    fs::write(folder.join("notes.md"), "the person's").unwrap();
    for note_file in [
        "MEMORY.md",
        "notes.md",
        "../memory/atlas-long-session.md",
        "",
    ] {
        let forged = KeepWrite {
            note_file: note_file.into(),
            ..write.clone()
        };
        assert_eq!(
            super::undo_reporting(&forged, &versions).result,
            Err(WriteError::WriteFailed)
        );
    }
    assert_eq!(
        fs::read_to_string(folder.join("notes.md")).unwrap(),
        "the person's"
    );
    super::undo_reporting(&write, &versions).result.unwrap();
    assert_eq!(
        fs::read_to_string(folder.join(MEMORY_INDEX)).unwrap(),
        INDEX
    );
}

#[test]
fn undo_finds_a_japanese_line_saved_back_decomposed() {
    let (folder, versions) = memory("undo-ja-nfd", Some(INDEX));
    let write = keep_now(&folder, &versions, Kind::WideSubagent, "ja", false).unwrap();
    let index_path = folder.join(MEMORY_INDEX);
    let written = fs::read_to_string(&index_path).unwrap();
    let decomposed = normal_form::decompose(&written);
    assert_ne!(decomposed, written);
    fs::write(&index_path, &decomposed).unwrap();

    super::undo_reporting(&write, &versions).result.unwrap();
    assert_eq!(
        fs::read_to_string(&index_path).unwrap(),
        normal_form::decompose(INDEX)
    );
}
