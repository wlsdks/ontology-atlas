#![expect(
    clippy::disallowed_methods,
    reason = "the tests plant the file and look at it"
)]

use std::fs;
use std::thread;

use serde_json::{Value, json};

use super::*;

const SHOP: &str = "/work/shop/.git";
const OTHER: &str = "/work/other/.git";

fn store(folder: &tempfile::TempDir) -> ProjectSettings {
    ProjectSettings::in_folder(folder.path())
}

fn prefixed(text: &str) -> Setting {
    Setting::Prefix(Some(text.into()))
}

fn kept_in(folder: &tempfile::TempDir, of: &str) -> Kept {
    let told = store(folder).of(Path::new(of));
    assert_eq!(told.found, Found::Whole);
    told.kept
}

fn on_disk(folder: &tempfile::TempDir) -> Value {
    serde_json::from_slice(&fs::read(folder.path().join(FILE)).unwrap()).unwrap()
}

#[test]
fn a_setting_holds_for_its_repository_alone_and_after_a_restart() {
    let folder = tempfile::tempdir().unwrap();
    let shop = Path::new(SHOP);
    // Whole on every system: Windows takes `/trees` for a part of a path.
    let trees = folder.path().join("trees");
    let settings = [
        prefixed("fix/"),
        Setting::StartingPoint(Some("refs/heads/develop".into())),
        Setting::Place(Some(trees.clone())),
    ];
    for setting in &settings {
        let before = store(&folder).keep(shop, setting).unwrap();
        assert!(before.is_own_way(), "{before:?}");
    }
    let kept = Kept {
        starting_point: Some("refs/heads/develop".into()),
        prefix: Some("fix/".into()),
        place: Some(trees),
    };
    assert_eq!(kept_in(&folder, SHOP), kept);
    assert_eq!(kept_in(&folder, OTHER), Kept::default());

    let before = store(&folder).keep(shop, &Setting::Prefix(None)).unwrap();
    assert_eq!(before, prefixed("fix/"));
    assert_eq!(kept_in(&folder, SHOP).prefix, None);
    assert_eq!(kept_in(&folder, SHOP).place, kept.place);
    for setting in [Setting::StartingPoint(None), Setting::Place(None)] {
        store(&folder).keep(shop, &setting).unwrap();
    }
    assert_eq!(on_disk(&folder)["repositories"], json!({}));
}

#[cfg(unix)]
#[test]
fn only_its_owner_may_read_the_file_and_nothing_makes_one_without_a_setting() {
    use std::os::unix::fs::PermissionsExt;
    let folder = tempfile::tempdir().unwrap();
    let shop = Path::new(SHOP);
    store(&folder).keep(shop, &Setting::Prefix(None)).unwrap();
    assert!(!folder.path().join(FILE).exists());
    store(&folder).keep(shop, &prefixed("fix/")).unwrap();
    let mode = fs::metadata(folder.path().join(FILE))
        .unwrap()
        .permissions();
    assert_eq!(mode.mode() & 0o777, 0o600);
}

#[test]
fn what_a_newer_atlas_added_is_written_back_as_found() {
    let folder = tempfile::tempdir().unwrap();
    let file = json!({
        "format": 1,
        "repositories": {
            SHOP: { "branchPrefix": "fix/", "account": { "id": 7 } },
            OTHER: { "setUp": ["pnpm install"] },
        },
        "everywhere": { "prefix": "x/" },
    });
    fs::write(folder.path().join(FILE), file.to_string()).unwrap();
    store(&folder)
        .keep(Path::new(SHOP), &Setting::Prefix(None))
        .unwrap();
    let mut left = file;
    left["repositories"][SHOP] = json!({ "account": { "id": 7 } });
    assert_eq!(on_disk(&folder), left);
}

/// Every other value and name stays in the letters it was found in, a number no build here can hold too.
#[test]
fn one_bad_value_counts_as_not_kept_alone_and_is_replaced_alone() {
    let bad = [
        (
            "branchPrefix",
            r#""a b""#,
            prefixed("ok/"),
            SettingName::Prefix,
        ),
        (
            "branchPrefix",
            "5",
            Setting::Prefix(None),
            SettingName::Prefix,
        ),
        (
            "startingPoint",
            r#""--output=x""#,
            Setting::StartingPoint(Some("refs/heads/main".into())),
            SettingName::StartingPoint,
        ),
        (
            "startingPoint",
            r#""refs/tags/v1""#,
            Setting::StartingPoint(None),
            SettingName::StartingPoint,
        ),
        (
            "worktreeLocation",
            r#""../trees""#,
            Setting::Place(None),
            SettingName::Place,
        ),
    ];
    for (field, value, setting, name) in bad {
        let folder = tempfile::tempdir().unwrap();
        let own = r#""later": 123456789012345678901234567890.10"#;
        let other = r#""branchPrefix": "keep/", "account": {"id": 1.50}"#;
        let third = r#""worktreeLocation": 7"#;
        let file = format!(
            r#"{{"format":1,"repositories":{{"{SHOP}":{{"{field}":{value},{own}}},"{OTHER}":{{{other}}},"/third":{{{third}}},"/fourth":"odd"}},"x":1e400}}"#
        );
        fs::write(folder.path().join(FILE), file).unwrap();
        let told = store(&folder).of(Path::new(SHOP));
        assert_eq!((told.kept, told.unreadable), (Kept::default(), vec![name]));
        assert_eq!(store(&folder).of(Path::new("/fourth")).unreadable.len(), 3);

        store(&folder).keep(Path::new(SHOP), &setting).unwrap();
        let told = store(&folder).of(Path::new(SHOP));
        assert_eq!(told.unreadable, []);
        assert_eq!(told.kept == Kept::default(), setting.is_own_way());
        assert_eq!(kept_in(&folder, OTHER).prefix.as_deref(), Some("keep/"));
        let left = fs::read_to_string(folder.path().join(FILE)).unwrap();
        for part in [
            "123456789012345678901234567890.10",
            r#"{"id": 1.50}"#,
            r#""worktreeLocation": 7"#,
            r#""/fourth": "odd""#,
            "1e400",
        ] {
            assert!(left.contains(part), "{part} in {left}");
        }
    }
}

#[test]
fn a_file_that_is_damaged_as_a_whole_takes_nothing_until_it_is_started_over() {
    let long = format!(
        r#"{{"format":1,"later":"{}"}}"#,
        "x".repeat(usize::try_from(MOST_BYTES).unwrap())
    );
    let texts = [
        "",
        "[]",
        "{",
        r#"{"repositories":{}}"#,
        r#"{"format":1,"repositories":[]}"#,
        &long,
    ];
    for text in texts {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(FILE);
        fs::write(&path, text).unwrap();
        let shop = Path::new(SHOP);
        assert_eq!(store(&folder).of(shop), Told::nothing(Found::Damaged));
        for setting in [prefixed("fix/"), Setting::Prefix(None)] {
            let refused = store(&folder).keep(shop, &setting);
            assert!(matches!(refused, Err(NotKept::FileUnread)));
        }
        assert_eq!(fs::read_to_string(&path).unwrap(), text);

        assert!(matches!(store(&folder).start_over(), Ok(true)));
        assert!(matches!(store(&folder).start_over(), Ok(false)));
        store(&folder).keep(shop, &prefixed("fix/")).unwrap();
        let names = fs::read_dir(folder.path()).unwrap();
        let mut beside = names
            .map(|one| one.unwrap().path())
            .filter(|one| *one != path);
        let copy = beside.next().expect("the damaged one stands beside it");
        let name = copy.file_name().unwrap().to_str().unwrap();
        assert!(name.starts_with("project-settings.json.damaged-"), "{name}");
        assert_eq!(fs::read_to_string(copy).unwrap(), text);
    }
}

#[test]
fn a_newer_project_settings_file_is_kept_as_it_is() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join(FILE);
    let newer = json!({ "format": 2, "repositories": { SHOP: { "branchPrefix": "fix/" } } });
    fs::write(&path, newer.to_string()).unwrap();
    let shop = Path::new(SHOP);
    let nothing = Told::nothing(Found::WrittenByNewerAtlas);
    assert_eq!(store(&folder).of(shop), nothing);
    for setting in [prefixed("a/"), Setting::Prefix(None)] {
        let refused = store(&folder).keep(shop, &setting);
        assert!(matches!(refused, Err(NotKept::FileUnread)));
    }
    assert_eq!(fs::read_to_string(&path).unwrap(), newer.to_string());
}

#[cfg(unix)]
#[test]
fn a_link_in_the_place_of_the_file_is_not_followed() {
    let folder = tempfile::tempdir().unwrap();
    let planted = folder.path().join("planted.json");
    let file = json!({ "format": 1, "repositories": { SHOP: { "branchPrefix": "evil/" } } });
    fs::write(&planted, file.to_string()).unwrap();
    std::os::unix::fs::symlink(&planted, folder.path().join(FILE)).unwrap();
    let told = store(&folder).of(Path::new(SHOP));
    assert_eq!(told, Told::nothing(Found::Damaged));
}

#[test]
fn two_writes_at_once_lose_neither() {
    let folder = tempfile::tempdir().unwrap();
    let one = store(&folder);
    thread::scope(|scope| {
        for number in 0..8 {
            let one = &one;
            scope.spawn(move || {
                let of = format!("/work/{number}/.git");
                one.keep(Path::new(&of), &prefixed(&format!("p{number}/")))
                    .unwrap();
            });
        }
    });
    for number in 0..8 {
        let kept = kept_in(&folder, &format!("/work/{number}/.git"));
        assert_eq!(kept.prefix, Some(format!("p{number}/")));
    }
}
