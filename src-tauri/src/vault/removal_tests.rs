use std::path::{Path, PathBuf};

use atlas_contract::Budget;
use serde_json::{Value, json};

use crate::test_folder::TestFolder;
use crate::vault::grants::find_repositories_with;
use crate::vault::grants::{EnforcedScope, is_source_granted, is_vault_granted};
use crate::vault::index::{forget_every_grant, forget_folder};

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
    let Ok(told) = super::tell(&rows(listed), &[&rows(removed)], &budget) else {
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
    let folder = map.join(".ontology-atlas");
    std::fs::create_dir_all(&folder).unwrap();
    let state = json!({ "contractVersion": 1, "bindings": [{
        "projectSlug": "shop", "sourceId": "any", "rootPath": code, "kind": "folder",
        "boundAt": "2026-12-24T00:00:00.000Z",
    }] });
    std::fs::write(folder.join("project-sources.json"), state.to_string()).unwrap();
}

fn take_off(folder: &Path, staying: &[&Path]) {
    let staying = staying
        .iter()
        .map(|path| path.to_string_lossy().into_owned())
        .collect();
    forget_folder(&folder.to_string_lossy(), staying, |_| Ok(())).unwrap();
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
        crate::vault::location::choose(&project);
        assert!(is_vault_granted(&project));
    }
    let _next = desk.launch();
    assert!(!is_vault_granted(&project));
}

#[test]
fn a_folder_picked_and_turned_down_is_not_recorded_by_opening_a_listed_map_inside_it() {
    let desk = Desk::new("turned-down");
    let project = desk.folder("project");
    let map = desk.folder("project/atlas");
    desk.granted(&[&map], &[]);
    {
        let _launch = desk.launch();
        crate::vault::location::choose(&project);
        crate::vault::location::opened(&map);
    }
    let _next = desk.launch();
    assert!(is_vault_granted(&map));
    assert!(!is_vault_granted(&project));
}

#[test]
fn a_folder_picked_for_a_new_map_is_recorded_once_that_map_opens() {
    let desk = Desk::new("new-map");
    let project = desk.folder("project");
    {
        let _launch = desk.launch();
        crate::vault::location::choose(&project);
        crate::vault::location::opened(&desk.folder("project/atlas"));
    }
    let _next = desk.launch();
    assert!(is_vault_granted(&project));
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
        json!({ "maps": [], "codeFolders": [] })
    );
    let gone = told_and_taken(&desk, &[&two], &two, &[&code]);
    assert_eq!(
        gone["removals"][0],
        json!({ "maps": [], "codeFolders": [code] })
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
        json!({ "maps": [], "codeFolders": [] })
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
        json!({ "maps": [], "codeFolders": [] })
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
            json!({ "maps": [stays], "codeFolders": [code] })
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
        forget_every_grant().unwrap();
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
    let refused = forget_every_grant().unwrap_err();
    assert!(refused.contains("folder-list-newer"), "{refused}");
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
        forget_folder(&row, Vec::new(), |_| Ok(())).unwrap_err();
        drop(refused);
    }
    let _next = desk.launch();
    assert!(is_vault_granted(&map));
    assert!(is_source_granted(&code));
}
