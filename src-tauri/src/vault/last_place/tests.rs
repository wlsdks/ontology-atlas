use std::path::{Path, PathBuf};

use serde_json::json;

use super::{LastPlace, PlacesStore, RECORDS_KEPT, key_of};

fn record(value: serde_json::Value) -> LastPlace {
    serde_json::from_value(value).expect("a record the page could send")
}

fn sample() -> LastPlace {
    record(json!({
        "v": 1,
        "place": { "p": "capability:카탈로그", "open": "domain:catalog,domain:order", "lens": "workarounds" },
        "cameras": {
            "flat": { "x": 12.5, "y": -40.0, "scale": 1.75 },
            "hex": { "bx": 3.25, "by": -1.5, "zoom": 1.4 },
            "neural": { "x": 2.0, "y": 8.0, "scale": 0.9, "yaw": 1.1, "pitch": 0.6 }
        }
    }))
}

fn store_in(folder: &Path) -> (PlacesStore, PathBuf) {
    let path = folder.join("data").join("last-places.json");
    (PlacesStore::at(path.clone()), path)
}

#[test]
fn a_written_record_reads_back_as_written_with_its_time_stamped() {
    let folder = tempfile::tempdir().unwrap();
    let (store, path) = store_in(folder.path());
    let root = Path::new("/Users/someone/vault");
    let kept = store.write(root, sample(), 1_700).unwrap();
    assert_eq!(kept.saved_at, 1_700);
    let read = store.read(root).expect("the record just written");
    assert_eq!(read, kept);
    assert_eq!(
        read.place.get("p").map(String::as_str),
        Some("capability:카탈로그")
    );
    // The file names the folder only by its digest.
    let text = std::fs::read_to_string(&path).unwrap();
    assert!(!text.contains("/Users/someone/vault"), "{text}");
    assert!(text.contains(&key_of(root)));
}

#[test]
fn a_write_replaces_the_file_by_rename_and_leaves_no_temporary() {
    let folder = tempfile::tempdir().unwrap();
    let (store, path) = store_in(folder.path());
    let root = Path::new("/vault");
    store.write(root, sample(), 1).unwrap();
    // A hard link to the old file keeps the old bytes: the write replaced the file, it never
    // truncated it in place.
    let linked = folder.path().join("before.json");
    std::fs::hard_link(&path, &linked).unwrap();
    let before = std::fs::read(&linked).unwrap();
    let mut moved = sample();
    moved.place.insert("p".into(), "domain:order".into());
    store.write(root, moved, 2).unwrap();
    assert_eq!(std::fs::read(&linked).unwrap(), before);
    assert_ne!(std::fs::read(&path).unwrap(), before);
    let leftovers: Vec<_> = std::fs::read_dir(path.parent().unwrap())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(
        leftovers,
        vec![std::ffi::OsString::from("last-places.json")]
    );
}

#[test]
fn an_invalid_or_other_version_record_is_refused_and_reads_as_none() {
    let folder = tempfile::tempdir().unwrap();
    let (store, path) = store_in(folder.path());
    let root = Path::new("/vault");
    let refused = [
        json!({ "v": 2, "place": {}, "cameras": {} }),
        json!({ "v": 1, "place": {}, "cameras": { "flat": { "x": 0.0, "y": 0.0, "scale": 0.0 } } }),
        json!({ "v": 1, "place": {}, "cameras": { "hex": { "bx": 0.0, "by": 0.0, "zoom": -1.0 } } }),
        json!({ "v": 1, "place": {}, "cameras": { "neural": { "x": 0.0, "y": 0.0, "scale": 1.0, "yaw": 0.0, "pitch": 2.0 } } }),
        json!({ "v": 1, "place": { "": "x" }, "cameras": {} }),
        json!({ "v": 1, "place": { "p=x&q": "x" }, "cameras": {} }),
        // One-time acts and other address keys are never a place: a planted one would open a panel.
        json!({ "v": 1, "place": { "ask": "x" }, "cameras": {} }),
        json!({ "v": 1, "place": { "p": "domain:a", "edit": "domain:a" }, "cameras": {} }),
    ];
    for value in refused {
        let error = store.write(root, record(value.clone()), 1).unwrap_err();
        assert_eq!(error, "last-place-invalid", "{value}");
    }
    assert!(
        serde_json::from_value::<LastPlace>(
            json!({ "v": 1, "place": {}, "cameras": {}, "path": "/x" })
        )
        .is_err()
    );
    assert!(store.read(root).is_none());

    // A record of another version already on disk, or a damaged file, reads as none.
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let other = json!({ "v": 1, "places": { key_of(root): { "v": 9, "savedAt": 1, "place": {}, "cameras": {} } } });
    std::fs::write(&path, other.to_string()).unwrap();
    assert!(store.read(root).is_none());
    let planted = json!({ "v": 1, "places": { key_of(root): { "v": 1, "savedAt": 1, "place": { "workbench": "edit" }, "cameras": {} } } });
    std::fs::write(&path, planted.to_string()).unwrap();
    assert!(
        store.read(root).is_none(),
        "a key outside the place reads as no record"
    );
    std::fs::write(&path, b"{ not json").unwrap();
    assert!(store.read(root).is_none());
    // And a write over a damaged file starts it again.
    store.write(root, sample(), 3).unwrap();
    assert_eq!(store.read(root).unwrap().saved_at, 3);
}

#[test]
fn the_file_keeps_the_eight_newest_folders_and_stays_under_64_kib() {
    let folder = tempfile::tempdir().unwrap();
    let (store, path) = store_in(folder.path());
    let long_open = (0..900)
        .map(|n| format!("domain:d{n}"))
        .collect::<Vec<_>>()
        .join(",");
    for n in 0..12_u64 {
        let mut full = sample();
        // Just under the record bound, so eight of them test the file's.
        full.place.insert("open".into(), long_open[..7_400].into());
        full.place.insert("realm".into(), format!("project:p{n}"));
        let kept = store
            .write(&PathBuf::from(format!("/vault-{n}")), full, 100 + n)
            .unwrap();
        assert!(
            kept.place.contains_key("open"),
            "an open list under the bound stays"
        );
    }
    for n in 0..4 {
        assert!(
            store.read(&PathBuf::from(format!("/vault-{n}"))).is_none(),
            "the oldest went"
        );
    }
    for n in 4..12 {
        assert!(
            store.read(&PathBuf::from(format!("/vault-{n}"))).is_some(),
            "the newest stay"
        );
    }
    assert_eq!(RECORDS_KEPT, 8);
    let size = std::fs::metadata(&path).unwrap().len();
    assert!(size < 64 * 1024, "{size} bytes");
}

#[test]
fn a_record_above_the_bound_drops_its_open_list_first() {
    let folder = tempfile::tempdir().unwrap();
    let (store, _) = store_in(folder.path());
    let root = Path::new("/vault");
    let mut big = sample();
    big.place.insert("open".into(), "domain:x,".repeat(1_000));
    let kept = store.write(root, big, 1).unwrap();
    assert!(!kept.place.contains_key("open"));
    assert_eq!(
        kept.place.get("lens").map(String::as_str),
        Some("workarounds")
    );
    assert_eq!(kept.cameras, sample().cameras);

    let mut still_big = sample();
    still_big.place.insert("realm".into(), "x".repeat(9_000));
    assert_eq!(
        store.write(root, still_big, 2).unwrap_err(),
        "last-place-too-large"
    );
    assert!(
        !store.read(root).unwrap().place.contains_key("open"),
        "the refused write changed nothing"
    );
}

#[test]
fn forgetting_a_folder_deletes_its_record_alone() {
    let folder = tempfile::tempdir().unwrap();
    let (store, _) = store_in(folder.path());
    let gone = Path::new("/vault-gone");
    let kept = Path::new("/vault-kept");
    store.write(gone, sample(), 1).unwrap();
    store.write(kept, sample(), 2).unwrap();
    store.forget(gone).unwrap();
    assert!(store.read(gone).is_none());
    assert!(store.read(kept).is_some());
    // Forgetting a folder without a record, or with no file at all, is no error.
    store.forget(gone).unwrap();
    let (empty, path) = store_in(&folder.path().join("empty"));
    empty.forget(gone).unwrap();
    assert!(!path.exists());
}

#[test]
fn the_last_of_two_writes_wins() {
    let folder = tempfile::tempdir().unwrap();
    let (store, _) = store_in(folder.path());
    let root = Path::new("/vault");
    let threads: Vec<_> = (0..2_u64)
        .map(|n| {
            let path = folder.path().join("data").join("last-places.json");
            std::thread::spawn(move || {
                let mut place = sample();
                place.place.insert("p".into(), format!("capability:c{n}"));
                PlacesStore::at(path)
                    .write(Path::new("/vault"), place, 10 + n)
                    .unwrap();
            })
        })
        .collect();
    for thread in threads {
        thread.join().unwrap();
    }
    let read = store.read(root).unwrap();
    // Whichever took the lock last is what stays, whole.
    assert!(matches!(
        read.place.get("p").map(String::as_str),
        Some("capability:c0" | "capability:c1")
    ));
    assert_eq!(read.cameras, sample().cameras);
}

#[test]
fn a_folder_taken_off_the_list_loses_its_record_even_once_it_is_gone_from_disk() {
    let folder = tempfile::tempdir().unwrap();
    let (store, path) = store_in(folder.path());
    let gone = folder.path().join("moved-away");
    std::fs::create_dir(&gone).unwrap();
    let root = crate::verbatim::canonicalize(&gone).unwrap();
    store.write(&root, sample(), 1).unwrap();
    store.write(Path::new("/elsewhere"), sample(), 2).unwrap();
    std::fs::remove_dir(&gone).unwrap();
    // The launch's store, which `vault_index_forget` deletes through. A path no record was ever
    // written for (only a granted folder gets one) deletes nothing.
    super::initialize(path.clone());
    let before = std::fs::read(&path).unwrap();
    super::forget(Path::new("/never/listed"));
    assert_eq!(std::fs::read(&path).unwrap(), before);
    super::forget(&root);
    assert!(store.read(&root).is_none());
    assert!(store.read(Path::new("/elsewhere")).is_some());
}
