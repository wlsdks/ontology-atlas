use std::path::{Path, PathBuf};

use atlas_contract::Budget;
use serde_json::{Value, json};

use crate::grants::find_repositories_with;
use crate::grants::{EnforcedScope, is_source_granted, is_vault_granted};
use crate::taking_off::{forget_every_grant, take_row_off};
use crate::test_folder::TestFolder;
use crate::{FoldersInUse, ListMoment, OffTheList, code_read_by};

/// A person's folders, and beside them the two records of what they granted.
struct Desk {
    base: TestFolder,
}

impl Desk {
    fn new(label: &str) -> Self {
        let base = TestFolder::plain(&format!("removal-{label}"));
        std::fs::create_dir(base.join("records")).unwrap();
        Self { base }
    }

    fn folder(&self, path: &str) -> PathBuf {
        let folder = self.base.join(path);
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    fn record(&self, name: &str) -> PathBuf {
        self.base.join("records").join(name)
    }

    fn granted(&self, vaults: &[&Path], sources: &[&Path]) {
        for (name, roots) in [
            ("granted-vault-roots.json", vaults),
            ("granted-source-roots.json", sources),
        ] {
            std::fs::write(self.record(name), serde_json::to_vec(roots).unwrap()).unwrap();
        }
    }

    fn launch(&self) -> EnforcedScope {
        EnforcedScope::restoring(
            &self.record("granted-vault-roots.json"),
            &self.record("granted-source-roots.json"),
        )
    }
}

/// What a press that takes `removed` off `listed` is told, as the page reads it.
fn told(listed: &[&Path], removed: &[&Path]) -> Value {
    let rows = |paths: &[&Path]| -> Vec<String> {
        paths
            .iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect()
    };
    let budget = Budget::of(std::time::Duration::from_secs(60));
    let Ok(told) = super::tell(&rows(listed), &[&rows(removed)], Some(Vec::new()), &budget) else {
        panic!("the lists can be read");
    };
    serde_json::to_value(told).unwrap()
}

/// Asks what the press takes, presses, and has the next launch show that exactly this went.
fn told_and_taken(desk: &Desk, listed: &[&Path], removed: &Path, code: &[&Path]) -> Value {
    let staying: Vec<&Path> = listed
        .iter()
        .copied()
        .filter(|row| *row != removed)
        .collect();
    let before: Vec<bool>;
    let told = {
        let _launch = desk.launch();
        before = code.iter().map(|code| is_source_granted(code)).collect();
        let told = told(listed, &[removed]);
        take_off(removed, &staying);
        told
    };
    let _next = desk.launch();
    for (code, was) in code.iter().zip(before) {
        let named = told["removals"][0]["codeFolders"]
            .as_array()
            .unwrap()
            .contains(&json!(code));
        let lost = was && !is_source_granted(code);
        assert_eq!(named, lost, "{}: {told}", code.display());
    }
    told
}

fn bind(map: &Path, code: &Path) {
    let state = json!({ "contractVersion": 1, "bindings": [{
        "projectSlug": "shop", "sourceId": "any", "rootPath": code, "kind": "folder",
        "boundAt": "2026-12-24T00:00:00.000Z",
    }] });
    write_state(map, &state.to_string());
}

fn write_state(map: &Path, text: &str) {
    let folder = map.join(".ontology-atlas");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("project-sources.json"), text).unwrap();
}

fn take_off(folder: &Path, staying: &[&Path]) {
    let rows: Vec<String> = staying
        .iter()
        .map(|path| path.to_string_lossy().into_owned())
        .collect();
    take_row_off(&folder.to_string_lossy(), &rows, |_| Ok(())).unwrap();
}

#[test]
fn a_connected_code_folder_goes_with_the_last_map_that_reads_it() {
    let desk = Desk::new("connected");
    let [one, two, code] = ["one", "two", "code"].map(|name| desk.folder(name));
    bind(&one, &code);
    bind(&two, &code);
    desk.granted(&[&one, &two], &[&code]);
    {
        let _launch = desk.launch();
        take_off(&one, &[&two]);
    }
    {
        let _launch = desk.launch();
        assert!(is_source_granted(&code), "the other map still reads it");
        take_off(&two, &[]);
    }
    let _launch = desk.launch();
    assert!(!is_source_granted(&code));
}

#[test]
fn a_folder_picked_and_not_opened_is_granted_until_atlas_quits() {
    let desk = Desk::new("cancelled");
    let project = desk.folder("project");
    {
        let _launch = desk.launch();
        crate::location::choose(&project);
        assert!(is_vault_granted(&project));
    }
    let _next = desk.launch();
    assert!(!is_vault_granted(&project));
}

#[test]
fn a_folder_turned_down_is_not_recorded_by_opening_a_map_inside_it() {
    let desk = Desk::new("turned-down");
    let project = desk.folder("project");
    let listed = desk.folder("project/atlas");
    desk.granted(&[&listed], &[]);
    {
        let _launch = desk.launch();
        crate::location::choose(&project);
        crate::location::opened(&listed, None);
    }
    let _next = desk.launch();
    assert!(is_vault_granted(&listed));
    assert!(!is_vault_granted(&project));
}

#[test]
fn a_folder_picked_is_recorded_once_the_map_inside_it_opens() {
    for (label, is_recorded) in [("new-map", false), ("listed-map", true)] {
        let desk = Desk::new(label);
        let project = desk.folder("project");
        let map = desk.folder("project/atlas");
        if is_recorded {
            desk.granted(&[&map], &[]);
        }
        {
            let _launch = desk.launch();
            crate::location::choose(&project);
            crate::location::opened(&map, Some(&project));
        }
        let _next = desk.launch();
        assert!(is_vault_granted(&project), "{label}");
    }
}

/// Its drive is detached, before the launch or during it, or its file cannot be read by this build.
#[test]
fn code_stays_while_a_listed_map_cannot_say_what_it_reads() {
    type Spoil = fn(&Path);
    let unreadable: [(&str, Spoil); 3] = [
        ("detached", |map| std::fs::remove_dir_all(map).unwrap()),
        ("malformed", |map| write_state(map, "{")),
        ("newer", |map| {
            write_state(map, r#"{ "contractVersion": 999, "bindings": [] }"#);
        }),
    ];
    for (label, spoil) in unreadable {
        let desk = Desk::new(&format!("unknown-{label}"));
        let [one, two, code] = ["one", "two", "code"].map(|name| desk.folder(name));
        bind(&one, &code);
        bind(&two, &code);
        for vaults in [vec![&*one, &*two], vec![&*one, &*two, &*code]] {
            desk.granted(&vaults, &[&code]);
            {
                let _launch = desk.launch();
                if two.exists() {
                    spoil(&two);
                }
                let told = told(&[&one, &two], &[&one]);
                assert_eq!(
                    told["removals"][0],
                    json!({ "maps": [], "pausedMaps": [], "codeFolders": [], "unchecked": true }),
                    "{label}"
                );
                take_off(&one, &[&two]);
            }
            let _next = desk.launch();
            assert!(is_source_granted(&code), "{label}");
        }
    }
}

#[test]
fn a_listed_folder_nobody_granted_is_told_alike_whatever_is_in_it() {
    let desk = Desk::new("not-granted");
    let [code, empty] = ["code/atlas", "empty/atlas"].map(|name| desk.folder(name));
    std::fs::write(code.join("Cargo.toml"), "").unwrap();
    let _launch = desk.launch();
    for folder in [code, empty] {
        let likely = super::code_of(&folder).likely().to_vec();
        assert_eq!(likely, [folder.parent().unwrap()], "{}", folder.display());
    }
}

/// The rows leave one after another, so one still listed keeps code from the row before it.
#[test]
fn missing_rows_forgotten_together_lose_what_they_are_told() {
    let desk = Desk::new("missing-together");
    let shop = desk.folder("one");
    let [one, two] = ["one/atlas", "two/atlas"].map(|name| desk.base.join(name));
    desk.granted(&[&one, &two], &[&shop]);
    let named = {
        let _launch = desk.launch();
        let told = told(&[&one, &two], &[&one, &two]);
        take_off(&one, &[&two]);
        take_off(&two, &[]);
        told["removals"][0]["codeFolders"].as_array().unwrap().len()
    };
    let _next = desk.launch();
    assert_eq!(named == 1, !is_source_granted(&shop));
}

#[test]
fn a_store_clear_all_could_not_delete_goes_at_the_next_launch() {
    use confined_files::fault_points::{Fault, FaultRun};
    let desk = Desk::new("clear-store");
    let hidden = desk.folder("hidden");
    let store = crate::undo_store::test_store_folder(&desk.base, &hidden);
    let undo = agent_undo::UndoStore::new(store.parent().unwrap(), &hidden);
    let turn = undo.begin_turn("talk", false).unwrap().turn_id;
    std::fs::write(hidden.join("a.md"), "the agent's").unwrap();
    undo.end_turn("talk", &turn, false, agent_undo::AgentWindow::Unknown)
        .unwrap();
    let ownerless = store.with_file_name("0123456789abcdef");
    std::fs::create_dir_all(ownerless.join("conversations")).unwrap();
    desk.granted(&[&hidden], &[]);
    {
        let _launch = desk.launch();
        let refused = [&store, &ownerless].map(|dir| {
            // Past the marks, at the deletion.
            FaultRun::under(&dir.join("conversations"), 0, Fault::Fails)
        });
        let is_empty = std::cell::Cell::new(false);
        let why = forget_every_grant(|| {
            is_empty.set(true);
            Ok(())
        })
        .unwrap_err();
        assert!(is_empty.get(), "no record grants anything any more");
        assert!(why.contains("folder-traces-not-deleted"), "{why}");
        drop(refused);
        assert!(store.exists() && ownerless.exists());
        assert_eq!(told(&[], &[])["undoLeft"], true);
    }
    let _next = desk.launch();
    assert!(!is_vault_granted(&hidden));
    crate::undo_store::finish_removals(&[]);
    assert!(!store.exists());
    assert!(!ownerless.exists());
    assert_eq!(told(&[], &[])["undoLeft"], false);
}

#[test]
fn clearing_everything_takes_permissions_back_beside_a_store_that_cannot_be_marked() {
    use confined_files::fault_points::{Fault, FaultRun};
    let desk = Desk::new("clear-unmarked");
    let hidden = desk.folder("hidden");
    let store = crate::undo_store::test_store_folder(&desk.base, &hidden);
    let other = store.with_file_name("0123456789abcdef");
    for dir in [&store, &other] {
        std::fs::create_dir_all(dir.join("conversations")).unwrap();
    }
    desk.granted(&[&hidden], &[]);
    {
        let _launch = desk.launch();
        let _no_mark = FaultRun::under(&store, 0, Fault::Fails);
        let _no_deletion = FaultRun::under(&store.join("conversations"), 0, Fault::Fails);
        let is_empty = std::cell::Cell::new(false);
        let why = forget_every_grant(|| {
            is_empty.set(true);
            Ok(())
        })
        .unwrap_err();
        assert!(is_empty.get(), "no record grants anything any more");
        assert!(why.contains("folder-traces-not-deleted"), "{why}");
        assert!(store.exists() && !other.exists());
    }
    let _next = desk.launch();
    assert!(!is_vault_granted(&hidden));
}

#[test]
fn a_launch_that_cannot_read_the_list_deletes_no_cleared_store() {
    let desk = Desk::new("clear-unread");
    let hidden = desk.folder("hidden");
    let store = crate::undo_store::test_store_folder(&desk.base, &hidden);
    let ownerless = store.with_file_name("0123456789abcdef");
    for dir in [&store, &ownerless] {
        std::fs::create_dir_all(dir).unwrap();
    }
    std::fs::write(
        store.join("vault-root"),
        hidden.to_string_lossy().as_bytes(),
    )
    .unwrap();
    let _marks = crate::undo_store::mark_every();
    for (list, is_kept) in [("{", true), ("[]", false)] {
        std::fs::write(desk.record("granted-vault-roots.json"), list).unwrap();
        let _launch = desk.launch();
        crate::undo_store::finish_removals(&[]);
        assert_eq!([store.exists(), ownerless.exists()], [is_kept; 2], "{list}");
    }
}

#[test]
fn a_removal_says_when_a_map_that_cannot_be_read_may_lose_code_in_the_folder() {
    let desk = Desk::new("may-lose");
    let [shop, other] = ["shop", "other"].map(|name| desk.folder(name));
    bind(&other, &shop);
    desk.granted(&[&shop, &other], &[]);
    let _launch = desk.launch();
    assert_eq!(
        told(&[&shop, &other], &[&shop])["removals"][0]["unchecked"],
        false
    );
    write_state(&other, "{");
    let told = told(&[&shop, &other], &[&shop]);
    assert_eq!(told["removals"][0]["unchecked"], true, "{told}");
}

#[test]
fn a_connected_code_folder_is_told_and_goes_with_its_last_map() {
    let desk = Desk::new("told-code");
    let [one, two, code] = ["one", "two", "code"].map(|name| desk.folder(name));
    bind(&one, &code);
    bind(&two, &code);
    desk.granted(&[&one, &two], &[&code]);
    let kept = told_and_taken(&desk, &[&one, &two], &one, &[&code]);
    assert_eq!(
        kept["removals"][0],
        json!({ "maps": [], "pausedMaps": [], "codeFolders": [], "unchecked": false })
    );
    let gone = told_and_taken(&desk, &[&two], &two, &[&code]);
    assert_eq!(
        gone["removals"][0],
        json!({ "maps": [], "pausedMaps": [], "codeFolders": [code], "unchecked": false })
    );
}

#[test]
fn a_code_folder_the_vault_picker_recorded_goes_the_same_way() {
    let desk = Desk::new("vault-record");
    let [map, code] = ["map", "code"].map(|name| desk.folder(name));
    bind(&map, &code);
    desk.granted(&[&map, &code], &[]);
    let told = told_and_taken(&desk, &[&map], &map, &[&code]);
    assert_eq!(told["removals"][0]["codeFolders"], json!([code]));
}

#[test]
fn a_code_folder_that_is_itself_listed_stays() {
    let desk = Desk::new("listed-code");
    let [map, code] = ["map", "code"].map(|name| desk.folder(name));
    bind(&map, &code);
    desk.granted(&[&map, &code], &[&code]);
    let told = told_and_taken(&desk, &[&map, &code], &map, &[&code]);
    assert_eq!(
        told["removals"][0],
        json!({ "maps": [], "pausedMaps": [], "codeFolders": [], "unchecked": false })
    );
}

#[test]
fn a_map_kept_in_docs_ontology_is_named_when_its_code_goes() {
    let desk = Desk::new("docs-ontology");
    let shop = desk.folder("shop");
    let [atlas, docs] = ["shop/atlas", "shop/docs/ontology"].map(|name| desk.folder(name));
    desk.granted(&[&shop], &[]);
    let told = told_and_taken(&desk, &[&atlas, &docs], &atlas, &[]);
    assert_eq!(told["removals"][0]["maps"], json!([docs]));
    let _next = desk.launch();
    assert!(is_vault_granted(&docs));
    assert!(!is_source_granted(&shop));
}

#[test]
fn a_map_whose_nearer_code_folder_stays_is_not_named() {
    let desk = Desk::new("nearer");
    let work = desk.folder("work");
    let shop = desk.folder("work/shop");
    let [other, map] = ["work/atlas", "work/shop/atlas"].map(|name| desk.folder(name));
    desk.granted(&[&work], &[&shop]);
    let told = told_and_taken(&desk, &[&other, &map], &other, &[&shop]);
    assert_eq!(
        told["removals"][0],
        json!({ "maps": [], "pausedMaps": [], "codeFolders": [], "unchecked": false })
    );
}

#[test]
fn a_map_whose_repository_is_still_found_is_not_named() {
    find_repositories_with(|path| {
        path.ancestors()
            .find(|folder| folder.join(".git").exists())
            .map(Path::to_path_buf)
    });
    let desk = Desk::new("repository");
    let mono = desk.folder("mono");
    desk.folder("mono/.git");
    let [other, map] = ["mono/atlas", "mono/app/docs/ontology"].map(|name| desk.folder(name));
    desk.granted(&[&mono], &[]);
    let told = told_and_taken(&desk, &[&other, &map], &other, &[]);
    assert_eq!(told["removals"][0]["maps"], json!([]));
    let _next = desk.launch();
    assert!(is_source_granted(&mono.join("app")));
}

#[test]
fn every_missing_row_taken_off_at_once_is_told_together() {
    let desk = Desk::new("missing");
    let shop = desk.folder("shop");
    let stays = desk.folder("shop/docs/ontology");
    let [one, two] = ["shop/atlas", "shop/old/atlas"].map(|name| desk.base.join(name));
    desk.granted(&[&shop], &[]);
    let _launch = desk.launch();
    let told = told(&[&one, &two, &stays], &[&one, &two]);
    assert_eq!(told["removals"][0]["maps"], json!([stays]));
}

/// The page takes several rows off one after another, and tells them as one press.
#[test]
fn rows_told_together_lose_what_they_lose_one_after_another() {
    let desk = Desk::new("together");
    let [one, two, stays] = ["one", "two", "shop/docs/ontology"].map(|name| desk.folder(name));
    let [code, shop] = ["code", "shop"].map(|name| desk.folder(name));
    let old = desk.folder("shop/atlas");
    bind(&one, &code);
    bind(&two, &code);
    desk.granted(&[&one, &two, &shop], &[&code]);
    {
        let _launch = desk.launch();
        let rows: [&Path; 4] = [&one, &two, &old, &stays];
        let told = told(&rows, &rows[..3]);
        assert_eq!(
            told["removals"][0],
            json!({ "maps": [stays], "pausedMaps": [], "codeFolders": [code], "unchecked": false })
        );
        take_off(&one, &rows[1..]);
        take_off(&two, &rows[2..]);
        take_off(&old, &rows[3..]);
    }
    let _next = desk.launch();
    assert!(is_vault_granted(&stays));
    for gone in [&code, &shop, &one, &two] {
        assert!(!is_source_granted(gone), "{}", gone.display());
    }
}

#[test]
fn clearing_everything_takes_back_what_no_row_shows() {
    let desk = Desk::new("everything");
    let [row, hidden, code] = ["row", "hidden", "code"].map(|name| desk.folder(name));
    desk.granted(&[&row, &hidden], &[&code]);
    {
        let _launch = desk.launch();
        assert_eq!(told(&[&row], &[&row])["unlisted"], 2);
        take_off(&row, &[]);
        forget_every_grant(|| Ok(())).unwrap();
        assert_eq!(told(&[], &[])["unlisted"], 0);
    }
    let _next = desk.launch();
    for path in [&row, &hidden, &code] {
        assert!(!is_source_granted(path), "{}", path.display());
        assert!(path.exists());
    }
}

/// Neither record may lose a grant when the other cannot be written.
#[test]
fn clearing_everything_changes_neither_record_beside_a_newer_one() {
    let desk = Desk::new("newer");
    let row = desk.folder("row");
    let _launch = EnforcedScope::beside_newer_sources(&desk.base.join("records"), &[&row]);
    let kept = ["granted-vault-roots.json", "granted-source-roots.json"]
        .map(|name| std::fs::read(desk.record(name)).unwrap());
    let store = crate::undo_store::test_store_folder(&desk.base, &row);
    std::fs::create_dir_all(&store).unwrap();
    assert_eq!(told(&[&row], &[&row])["unlisted"], Value::Null);
    let refused = forget_every_grant(|| panic!("the records are as they were")).unwrap_err();
    assert!(refused.contains("folder-list-newer"), "{refused}");
    assert_eq!(
        told(&[&row], &[&row])["undoLeft"],
        false,
        "the mark is back off"
    );
    let left = ["granted-vault-roots.json", "granted-source-roots.json"]
        .map(|name| std::fs::read(desk.record(name)).unwrap());
    assert_eq!(kept, left);
}

/// The list is saved last: what goes with the map comes back when that fails.
#[test]
fn a_removal_that_cannot_be_saved_keeps_the_code_folder_too() {
    use confined_files::fault_points::{Fault, FaultRun};
    let desk = Desk::new("not-saved");
    let [map, code] = ["map", "code"].map(|name| desk.folder(name));
    bind(&map, &code);
    desk.granted(&[&map], &[&code]);
    {
        let _launch = desk.launch();
        let refused = FaultRun::under(&desk.record("granted-vault-roots.json"), 0, Fault::Fails);
        let row = map.to_string_lossy();
        take_row_off(&row, &[], |_| Ok(())).unwrap_err();
        drop(refused);
    }
    let _next = desk.launch();
    assert!(is_vault_granted(&map));
    assert!(is_source_granted(&code));
}

/// The app asks this of a folder it was already allowed to read.
#[test]
fn a_folder_off_the_list_is_granted_until_atlas_quits_and_is_listed_no_more() {
    let desk = Desk::new("off-the-list");
    let [one, two, code] = ["one", "two", "code"].map(|name| desk.folder(name));
    bind(&one, &code);
    bind(&two, &code);
    desk.granted(&[&one, &two], &[&code]);
    let _launch = desk.launch();
    let is_listed = |folder: &Path| crate::is_listed(folder, Some(Vec::new()));
    take_off(&one, &[&two]);
    assert!(is_source_granted(&one) && !is_listed(&one));
    assert!(is_listed(&two) && is_listed(&code));
    take_off(&two, &[]);
    assert!(is_source_granted(&code) && !is_listed(&code));
    assert!(crate::is_listed(&code, None), "nobody can tell");
}

#[test]
fn what_is_deleted_of_a_folder_is_told_what_stays_with_the_code_its_map_reads() {
    let desk = Desk::new("told-what-stays");
    let [one, two, code] = ["one", "two", "code"].map(|name| desk.folder(name));
    bind(&one, &code);
    bind(&two, &code);
    desk.granted(&[&one, &two], &[&code]);
    let _launch = desk.launch();
    let told = std::cell::RefCell::new(Vec::new());
    let rows = [two.to_string_lossy().into_owned()];
    let staying = crate::taking_off::Staying::of_rows(&rows);
    let forget_history = |leaving: &crate::launch::Leaving| {
        told.borrow_mut()
            .push((leaving.code.to_vec(), leaving.staying.to_vec()));
        Ok(())
    };
    let known = crate::taking_off::Known::ByItsGrant;
    let named = one.to_string_lossy();
    crate::taking_off::forget_folder(&named, &staying, known, forget_history, |_| Ok(())).unwrap();
    let told = told.into_inner();
    let [(left, stays)] = &told[..] else {
        panic!("told once: {told:?}");
    };
    assert_eq!(left, std::slice::from_ref(&code));
    assert_eq!(*stays, [two, code]);
}

/// Its own row grants the one, and the picked folder around it does not.
#[test]
fn a_picked_folder_does_not_hold_what_merely_lies_in_it() {
    let desk = Desk::new("picked-around");
    let shop = desk.folder("dev/shop");
    let dev = desk.folder("dev");
    desk.granted(&[&shop], &[]);
    let _launch = desk.launch();
    let rows = [dev.to_string_lossy().into_owned()];
    let picked = [dev.clone()];
    let named = shop.to_string_lossy();
    for (folders_of_choices, stays) in [(None, vec![dev.clone()]), (Some(&picked[..]), Vec::new())]
    {
        let staying = crate::taking_off::Staying {
            rows: &rows,
            folders_of_choices,
            chosen: &[],
        };
        let told = std::cell::RefCell::new(None);
        let forget_history = |leaving: &crate::launch::Leaving| {
            told.replace(Some(leaving.staying.to_vec()));
            Ok(())
        };
        let known = crate::taking_off::Known::ByItsGrant;
        crate::taking_off::forget_folder(&named, &staying, known, forget_history, |_| Ok(()))
            .unwrap();
        let told = told.into_inner().unwrap();
        let places: Vec<&PathBuf> = told.iter().filter(|folder| **folder == dev).collect();
        assert_eq!(places.len(), stays.len(), "{told:?}");
        assert!(folders_of_choices.is_none() || told.is_empty(), "{told:?}");
    }
}

fn in_use(vault: &Path, code: Option<&Path>) -> FoldersInUse {
    FoldersInUse::since(ListMoment::now(), vault, code.map(Path::to_path_buf))
}

#[test]
fn what_was_open_as_its_folder_left_the_list_knows_it_also_once_the_folder_is_back() {
    let desk = Desk::new("in-use");
    let [one, two] = ["one", "two"].map(|name| desk.folder(name));
    desk.granted(&[&one, &two], &[]);
    let _launch = desk.launch();
    let (in_one, in_two) = (in_use(&one, None), in_use(&two, None));
    assert!(!in_one.one_left_the_list() && !in_two.one_left_the_list());
    take_off(&one, &[&two]);
    assert!(in_one.one_left_the_list());
    assert!(!in_two.one_left_the_list(), "the other folder goes on");
    assert!(in_use(&one, None).off_the_list().is_some(), "nothing opens");
    assert!(in_use(&two, None).off_the_list().is_none());
    crate::allow_as_one(&one);
    crate::opened(&one, Some(&one));
    assert!(in_one.one_left_the_list());
    let anew = in_use(&one, None);
    assert!(!anew.one_left_the_list() && anew.off_the_list().is_none());
    take_off(&one, &[&two]);
    assert!(anew.one_left_the_list() && anew.off_the_list().is_some());
}

#[test]
fn what_is_open_with_a_code_folder_knows_when_that_alone_left_the_list() {
    let desk = Desk::new("in-use-code");
    let [map, code] = ["map", "code"].map(|name| desk.folder(name));
    desk.granted(&[&map, &code], &[]);
    let _launch = desk.launch();
    let (on_map, with_code) = (in_use(&map, None), in_use(&map, Some(&code)));
    take_off(&code, &[&map]);
    assert!(with_code.one_left_the_list() && !on_map.one_left_the_list());
    assert_eq!(with_code.off_the_list(), Some(OffTheList::Code));
    crate::grant_source_root(&code);
    assert!(with_code.one_left_the_list() && with_code.off_the_list().is_none());
}

#[test]
fn code_that_a_listed_map_is_connected_to_stays_as_its_own_row_goes() {
    let desk = Desk::new("in-use-connected");
    let [map, code] = ["map", "code"].map(|name| desk.folder(name));
    bind(&map, &code);
    desk.granted(&[&map, &code], &[&code]);
    let _launch = desk.launch();
    let with_code = in_use(&map, Some(&code));
    take_off(&code, &[&map]);
    assert!(!with_code.one_left_the_list());
}

#[test]
fn what_is_open_on_a_map_ends_with_the_code_it_is_connected_to_also_since_it_was_opened() {
    let desk = Desk::new("in-use-bound");
    let [map, code] = ["map", "code"].map(|name| desk.folder(name));
    desk.granted(&[&map, &code], &[]);
    let _launch = desk.launch();
    let before = in_use(&map, None);
    bind(&map, &code);
    let after = FoldersInUse::since(ListMoment::now(), &map, code_read_by(&map));
    take_off(&code, &[&map]);
    assert!(before.one_left_the_list() && after.one_left_the_list());
    assert_eq!(after.off_the_list(), Some(OffTheList::Code));
}

#[test]
fn a_folder_that_left_is_not_back_with_one_beside_it_or_with_leave_to_read_around_it() {
    let desk = Desk::new("in-use-beside");
    let [one, two, mono] = ["mono/one", "mono/two", "mono"].map(|name| desk.folder(name));
    desk.granted(&[&one], &[]);
    find_repositories_with(|place| place.parent().map(Path::to_path_buf));
    let _launch = desk.launch();
    take_off(&one, &[]);
    crate::grants::grant_picked_root(&two);
    assert!(is_source_granted(&mono), "its repository can be read");
    crate::grant_source_root(&mono);
    assert_eq!(in_use(&one, None).off_the_list(), Some(OffTheList::Vault));
    assert!(in_use(&two, None).off_the_list().is_none());
}

#[test]
fn in_the_app_s_own_folder_one_that_left_is_back_only_once_it_is_made_again() {
    use crate::grants::{grant_app_container, opens_in_app_container};
    let desk = Desk::new("in-use-own");
    let [own, left, made] = ["own", "own/left", "own/made"].map(|name| desk.folder(name));
    desk.granted(&[], &[]);
    let _launch = desk.launch();
    grant_app_container(&own);
    let is_off = |folder: &Path| in_use(folder, None).off_the_list().is_some();
    take_off(&left, &[]);
    grant_app_container(&own);
    assert!(is_off(&left) && !is_off(&made));
    opens_in_app_container(&own, &own);
    assert!(is_off(&left), "nothing was made");
    opens_in_app_container(&own, &left);
    assert!(!is_off(&left));
    forget_every_grant(|| Ok(())).unwrap();
    grant_app_container(&own);
    assert!(is_off(&made));
    opens_in_app_container(&own, &made);
    assert!(!is_off(&made));
}

#[test]
fn code_in_the_app_s_own_folder_leaves_with_its_row() {
    let desk = Desk::new("in-use-own-code");
    let [map, own, code] = ["map", "own", "own/code"].map(|name| desk.folder(name));
    desk.granted(&[&map], &[]);
    let _launch = desk.launch();
    crate::grants::grant_app_container(&own);
    let with_code = in_use(&map, Some(&code));
    take_off(&code, &[&map]);
    assert_eq!(with_code.off_the_list(), Some(OffTheList::Code));
}

#[test]
fn code_below_a_folder_that_left_the_app_s_own_folder_leaves_with_it() {
    let desk = Desk::new("in-use-own-below");
    let [map, own, shop] = ["map", "own", "own/shop"].map(|name| desk.folder(name));
    let [code, beside] = ["own/shop/api", "own/shopping"].map(|name| desk.folder(name));
    desk.granted(&[&map], &[]);
    let _launch = desk.launch();
    crate::grants::grant_app_container(&own);
    let [with_code, with_beside] = [&code, &beside].map(|code| in_use(&map, Some(code)));
    let in_code = in_use(&code, None);
    take_off(&shop, &[&map]);
    assert_eq!(with_code.off_the_list(), Some(OffTheList::Code));
    assert_eq!(in_code.off_the_list(), Some(OffTheList::Vault));
    assert!(with_beside.off_the_list().is_none());
}

#[test]
fn a_map_with_a_row_in_a_folder_that_left_the_app_s_own_folder_goes_on() {
    let desk = Desk::new("in-use-own-row-inside");
    let [own, shop, notes] = ["own", "own/shop", "own/shop/notes"].map(|name| desk.folder(name));
    let _launch = desk.launch();
    for shop_is_granted in [false, true] {
        if shop_is_granted {
            crate::grants::grant_picked_root(&shop);
        }
        crate::grants::grant_app_container(&own);
        let in_notes = in_use(&notes, None);
        take_off(&shop, &[&notes]);
        assert!(!in_notes.one_left_the_list(), "{shop_is_granted}");
    }
}

#[test]
fn a_map_whose_chats_end_with_code_of_the_app_s_own_folder_is_named_before() {
    let desk = Desk::new("told-own-code");
    let [map, own, shop] = ["map", "own", "own/shop"].map(|name| desk.folder(name));
    let [code, kept] = ["own/shop/api", "own/kept"].map(|name| desk.folder(name));
    let other = desk.folder("other");
    bind(&map, &code);
    bind(&other, &kept);
    desk.granted(&[&map, &other], &[]);
    let _launch = desk.launch();
    crate::grants::grant_app_container(&own);
    let with_code = in_use(&map, Some(&code));
    let told = told(&[&map, &other, &shop], &[&shop]);
    let taken = &told["removals"][0];
    assert_eq!(taken["pausedMaps"], json!([map]));
    assert_eq!(
        (&taken["maps"], &taken["codeFolders"]),
        (&json!([]), &json!([]))
    );
    take_off(&shop, &[&map, &other]);
    assert_eq!(with_code.off_the_list(), Some(OffTheList::Code));
    crate::grant_source_root(&code);
    assert!(with_code.off_the_list().is_none());
}

/// A folder that holds `.git`, at `place` or above it, as the app finds it.
fn with_git(place: &Path) -> Option<PathBuf> {
    let mut around = place.ancestors();
    around
        .find(|folder| folder.join(".git").exists())
        .map(Path::to_path_buf)
}

/// Takes `removed` off `listed` one after another in one press. Holds that a chat of `map` ends with it
/// exactly where the question named the map, and answers whether it ended.
fn ends_as_told(listed: &[&Path], removed: &[&Path], map: &Path) -> bool {
    let chat = FoldersInUse::since(ListMoment::now(), map, code_read_by(map));
    let told = told(listed, removed);
    let taken = &told["removals"][0];
    let names = |field: &str| taken[field].as_array().unwrap().contains(&json!(map));
    let is_named = names("maps") || names("pausedMaps");
    let mut staying = listed.to_vec();
    for folder in removed {
        staying.retain(|row| row != folder);
        take_off(folder, &staying);
    }
    let anew = FoldersInUse::since(ListMoment::now(), map, code_read_by(map));
    let ended = chat.one_left_the_list();
    assert_eq!(anew.off_the_list().is_some(), ended, "{taken}");
    assert_eq!(is_named, ended, "{taken}");
    ended
}

#[test]
fn a_repository_that_left_keeps_no_chat_in_its_code() {
    find_repositories_with(with_git);
    for (place, is_in_own) in [("dev/shop", false), ("own/shop", false), ("own/shop", true)] {
        let desk = Desk::new("repository-left");
        let [map, own, shop] = ["map", "own", place].map(|name| desk.folder(name));
        let code = desk.folder(&format!("{place}/api"));
        std::fs::create_dir(shop.join(".git")).unwrap();
        bind(&map, &code);
        let recorded = [map.as_path(), &shop];
        desk.granted(&recorded[..if is_in_own { 1 } else { 2 }], &[]);
        let _launch = desk.launch();
        crate::grants::grant_app_container(&own);
        if is_in_own {
            crate::grants::grant_vault_root(&shop);
        }
        assert!(ends_as_told(&[&map, &shop], &[&shop], &map), "{place}");
    }
}

#[test]
fn a_folder_that_its_record_lost_leaves_with_its_code_all_the_same() {
    for list in [None, Some("{"), Some("[]")] {
        let desk = Desk::new("record-lost");
        let [map, shop, api] = ["map", "shop", "shop/api"].map(|name| desk.folder(name));
        bind(&map, &api);
        desk.granted(&[&map, &shop], &[]);
        let _launch = desk.launch();
        let record = desk.record("granted-vault-roots.json");
        match list {
            Some(text) => std::fs::write(record, text).unwrap(),
            None => std::fs::remove_file(record).unwrap(),
        }
        let in_api = in_use(&api, None);
        assert!(ends_as_told(&[&map, &shop], &[&shop], &map), "{list:?}");
        assert!(in_api.one_left_the_list(), "{list:?}");
    }
}

struct Watched {
    chat: FoldersInUse,
    record: PathBuf,
    searches: usize,
}

#[test]
fn what_leaves_is_noted_as_its_record_changes_and_no_search_comes_between() {
    static WATCHED: std::sync::Mutex<Option<Watched>> = std::sync::Mutex::new(None);
    find_repositories_with(|place| {
        if let Some(watched) = WATCHED.lock().unwrap().as_mut() {
            watched.searches += 1;
            let list = std::fs::read_to_string(&watched.record).unwrap();
            let is_listed = list.contains("/shop");
            assert!(is_listed || watched.chat.one_left_the_list());
        }
        with_git(place)
    });
    let desk = Desk::new("noted-at-once");
    let [shop, other, plain] = ["shop", "other", "plain"].map(|name| desk.folder(name));
    desk.granted(&[&shop, &other, &plain], &[]);
    let _launch = desk.launch();
    // Made since the launch, so it has to be searched for.
    std::fs::create_dir(other.join(".git")).unwrap();
    *WATCHED.lock().unwrap() = Some(Watched {
        chat: in_use(&shop, None),
        record: desk.record("granted-vault-roots.json"),
        searches: 0,
    });
    take_off(&shop, &[&other, &plain]);
    let watched = WATCHED.lock().unwrap().take().unwrap();
    assert!(watched.chat.one_left_the_list());
    assert_eq!(watched.searches, 1, "once, and only where one may be");
}

#[test]
fn a_repository_that_is_gone_since_the_launch_keeps_nothing() {
    find_repositories_with(with_git);
    let desk = Desk::new("repository-gone");
    let [map, mono] = ["map", "mono"].map(|name| desk.folder(name));
    let [one, two, code] = ["mono/one", "mono/two", "mono/one/api"].map(|name| desk.folder(name));
    std::fs::create_dir(mono.join(".git")).unwrap();
    bind(&map, &code);
    desk.granted(&[&map, &one, &two], &[]);
    let _launch = desk.launch();
    std::fs::remove_dir(mono.join(".git")).unwrap();
    assert!(ends_as_told(&[&map, &one, &two], &[&one], &map));
}

#[test]
fn code_goes_on_where_another_map_of_its_repository_stays() {
    find_repositories_with(with_git);
    let desk = Desk::new("repository-stays");
    let [map, mono] = ["map", "mono"].map(|name| desk.folder(name));
    let [one, two, code] = ["mono/one", "mono/two", "mono/one/api"].map(|name| desk.folder(name));
    std::fs::create_dir(mono.join(".git")).unwrap();
    bind(&map, &code);
    desk.granted(&[&map, &one, &two], &[]);
    let _launch = desk.launch();
    assert!(!ends_as_told(&[&map, &one, &two], &[&one], &map));
    assert!(ends_as_told(&[&map, &two], &[&two], &map));
}

#[test]
fn a_folder_taken_off_before_the_one_around_it_is_left_with_it() {
    for presses in [1, 2] {
        let desk = Desk::new("inner-then-outer");
        let [map, dev, shop] = ["map", "dev", "dev/shop"].map(|name| desk.folder(name));
        let code = desk.folder("dev/shop/api");
        bind(&map, &code);
        desk.granted(&[&map, &dev, &shop], &[]);
        let _launch = desk.launch();
        let in_code = in_use(&code, None);
        if presses == 1 {
            assert!(ends_as_told(&[&map, &dev, &shop], &[&shop, &dev], &map));
        } else {
            assert!(!ends_as_told(&[&map, &dev, &shop], &[&shop], &map));
            assert!(!in_code.one_left_the_list());
            assert!(ends_as_told(&[&map, &dev], &[&dev], &map));
        }
        assert!(in_code.one_left_the_list());
    }
}

#[test]
fn a_map_whose_code_lies_in_a_row_that_stays_goes_on_and_is_not_named() {
    let desk = Desk::new("own-row-stays");
    let [map, own, dev] = ["map", "own", "own/dev"].map(|name| desk.folder(name));
    let [shop, api, code] =
        ["own/dev/shop", "own/dev/shop/api", "own/dev/shop/api/src"].map(|name| desk.folder(name));
    bind(&map, &code);
    desk.granted(&[&map], &[]);
    let _launch = desk.launch();
    crate::grants::grant_app_container(&own);
    assert!(!ends_as_told(&[&map, &dev, &shop, &api], &[&shop], &map));
    assert!(!ends_as_told(&[&map, &dev, &api], &[&dev], &map));
    assert!(ends_as_told(&[&map, &api], &[&api], &map));
}

#[test]
fn a_removal_in_the_app_s_own_folder_says_where_a_map_cannot_tell_what_it_reads() {
    let desk = Desk::new("own-unchecked");
    let [map, own, shop] = ["map", "own", "own/shop"].map(|name| desk.folder(name));
    write_state(&map, "{");
    desk.granted(&[&map], &[]);
    let _launch = desk.launch();
    crate::grants::grant_app_container(&own);
    let told = told(&[&map, &shop], &[&shop]);
    assert_eq!(told["removals"][0]["unchecked"], true, "{told}");
}

#[test]
fn a_map_that_leaves_takes_no_code_that_another_still_reads() {
    let desk = Desk::new("in-use-shared");
    let [one, two, code] = ["one", "two", "code"].map(|name| desk.folder(name));
    bind(&one, &code);
    bind(&two, &code);
    desk.granted(&[&one, &two], &[&code]);
    let _launch = desk.launch();
    let in_two = in_use(&two, Some(&code));
    take_off(&one, &[&two]);
    assert!(!in_two.one_left_the_list());
}

#[test]
fn a_folder_that_leaves_while_one_around_it_stays_is_left_all_the_same() {
    let desk = Desk::new("in-use-inside");
    let map = desk.folder("shop/atlas");
    let shop = desk.folder("shop");
    desk.granted(&[&shop, &map], &[]);
    let _launch = desk.launch();
    let (in_map, in_shop) = (in_use(&map, None), in_use(&shop, None));
    take_off(&map, &[&shop]);
    assert!(in_map.one_left_the_list() && !in_shop.one_left_the_list());
}

#[test]
fn a_folder_goes_on_where_the_folder_around_it_leaves_and_it_has_a_row() {
    let desk = Desk::new("in-use-around");
    let [notes, map] = ["shop/notes", "shop/atlas"].map(|name| desk.folder(name));
    let shop = desk.folder("shop");
    desk.granted(&[&shop], &[]);
    let _launch = desk.launch();
    let [in_notes, in_map, in_shop] = [&notes, &map, &shop].map(|folder| in_use(folder, None));
    take_off(&shop, &[&notes, &map]);
    assert!(in_shop.one_left_the_list() && !in_notes.one_left_the_list());
    assert!(in_map.one_left_the_list(), "it is the map of what left");
    crate::allow_as_one(&notes);
    assert!(in_shop.off_the_list().is_some(), "a folder in it is not it");
    crate::allow_as_one(&shop);
    assert!(in_shop.off_the_list().is_none());
}

#[test]
fn a_removal_that_was_put_back_took_nothing() {
    let desk = Desk::new("in-use-put-back");
    let one = desk.folder("one");
    desk.granted(&[&one], &[]);
    let _launch = desk.launch();
    let in_one = in_use(&one, None);
    let staying = crate::taking_off::Staying::of_rows(&[]);
    let known = crate::taking_off::Known::ByItsGrant;
    let refuses = |_: &crate::launch::Leaving| {
        assert!(in_one.one_left_the_list(), "nothing goes on meanwhile");
        Err(std::io::Error::other("the disk"))
    };
    let named = one.to_string_lossy();
    crate::taking_off::forget_folder(&named, &staying, known, refuses, |_| Ok(())).unwrap_err();
    assert!(!in_one.one_left_the_list());
    forget_every_grant(|| Err(std::io::Error::other("the disk"))).unwrap_err();
    assert!(!in_one.one_left_the_list());
    forget_every_grant(|| Ok(())).unwrap();
    assert!(in_one.one_left_the_list());
}
