use super::*;

const MINUTE: u64 = 60 * 1_000;
const NINE: u64 = 1_800_000_000_000;

fn commit(letter: char) -> String {
    letter.to_string().repeat(40)
}

fn line(letter: char) -> String {
    letter.to_string().repeat(64)
}

fn seen(tip: char) -> SeenMerges {
    SeenMerges {
        line: line('0'),
        tip: commit(tip),
    }
}

fn tips(looks: Option<Looks>) -> (Option<String>, Option<String>) {
    let looks = looks.expect("a bookmark was kept");
    let tip = |look: Option<Look>| look.map(|look| look.tip);
    (tip(looks.earlier), tip(looks.base))
}

fn store() -> (tempfile::TempDir, LooksStore) {
    let folder = tempfile::tempdir().unwrap();
    let store = LooksStore::in_folder(folder.path());
    (folder, store)
}

#[test]
fn a_visit_keeps_its_list_and_the_next_one_starts_where_it_stopped() {
    let (_folder, store) = store();
    let root = Path::new("/Users/someone/map");
    assert_eq!(store.read(root, &line('0'), NINE), None);

    store.write(root, seen('a'), NINE).unwrap();
    assert_eq!(tips(store.read(root, &line('0'), NINE)), (None, None));

    let monday = NINE + 60 * 60 * MINUTE;
    let after_a = (None, Some(commit('a')));
    assert_eq!(tips(store.read(root, &line('0'), monday)), after_a);
    store.write(root, seen('b'), monday).unwrap();
    store.write(root, seen('c'), monday + 10 * MINUTE).unwrap();
    let still_reading = store.read(root, &line('0'), monday + 39 * MINUTE);
    assert_eq!(tips(still_reading), after_a);

    let after_c = (Some(commit('a')), Some(commit('c')));
    let next = monday + 40 * MINUTE;
    assert_eq!(tips(store.read(root, &line('0'), next)), after_c);
    assert_eq!(tips(store.read(root, &line('0'), next + MINUTE)), after_c);
}

#[test]
fn quiet_visits_leave_the_last_list_that_held_something_one_step_back() {
    let (_folder, store) = store();
    let root = Path::new("/map");
    for (hour, tip) in [(0, 'a'), (1, 'b'), (2, 'b'), (3, 'b')] {
        store
            .write(root, seen(tip), NINE + hour * 60 * MINUTE)
            .unwrap();
    }
    let later = store.read(root, &line('0'), NINE + 4 * 60 * MINUTE);
    assert_eq!(tips(later), (Some(commit('a')), Some(commit('b'))));
}

#[test]
fn a_clock_set_back_does_not_freeze_the_list() {
    let (_folder, store) = store();
    let root = Path::new("/map");
    store.write(root, seen('a'), NINE).unwrap();
    let last_year = NINE - 365 * 24 * 60 * MINUTE;
    let looks = tips(store.read(root, &line('0'), last_year));
    assert_eq!(looks, (None, Some(commit('a'))));
}

#[test]
fn each_folder_and_branch_has_its_own_and_a_folder_forgotten_loses_them_all() {
    let (folder, store) = store();
    let (one, two) = (Path::new("/Users/someone/one"), Path::new("/two"));
    let other_line = SeenMerges {
        line: line('1'),
        tip: commit('b'),
    };
    store.write(one, seen('a'), NINE).unwrap();
    store.write(one, other_line, NINE).unwrap();
    store.write(two, seen('c'), NINE).unwrap();
    let later = NINE + 60 * MINUTE;
    let base = |root, letter| tips(store.read(root, &line(letter), later)).1;
    assert_eq!(base(one, '0'), Some(commit('a')));
    assert_eq!(base(one, '1'), Some(commit('b')));

    let written = std::fs::read_to_string(&store.path).unwrap();
    assert!(!written.contains("someone"), "{written}");
    assert!(store.path.starts_with(folder.path()));

    store.forget(one).unwrap();
    assert_eq!(store.read(one, &line('0'), later), None);
    assert_eq!(store.read(one, &line('1'), later), None);
    assert_eq!(base(two, '0'), Some(commit('c')));
}

#[test]
fn what_is_no_commit_is_refused_and_a_damaged_file_reads_as_none() {
    let (_folder, store) = store();
    let root = Path::new("/map");
    let path = SeenMerges {
        line: line('0'),
        tip: "../../etc/passwd".into(),
    };
    assert!(store.write(root, path, NINE).is_err());
    assert!(!store.path.exists());

    store.write(root, seen('a'), NINE).unwrap();
    std::fs::write(&store.path, "{ half").unwrap();
    assert_eq!(store.read(root, &line('0'), NINE), None);
    store.write(root, seen('b'), NINE).unwrap();
    assert!(store.read(root, &line('0'), NINE).is_some());
}

#[test]
fn a_newer_merged_looks_file_is_kept_as_it_is() {
    let (folder, store) = store();
    let newer = folder.path().join("merged-looks/2/merged-looks.json");
    let theirs = br#"{"v":2,"looks":[]}"#;
    std::fs::create_dir_all(newer.parent().unwrap()).unwrap();
    std::fs::write(&newer, theirs).unwrap();
    let root = Path::new("/map");
    assert_eq!(store.read(root, &line('0'), NINE), None);
    store.write(root, seen('a'), NINE).unwrap();
    store.forget(root).unwrap();
    assert_eq!(std::fs::read(&newer).unwrap(), theirs);
}

#[test]
fn the_oldest_folders_go_first() {
    let (_folder, store) = store();
    for at in 0..=FOLDERS_KEPT as u64 {
        let root = format!("/map-{at}");
        store.write(Path::new(&root), seen('a'), NINE + at).unwrap();
    }
    assert_eq!(store.load().folders.len(), FOLDERS_KEPT);
    assert_eq!(store.read(Path::new("/map-0"), &line('0'), NINE), None);
    assert!(store.read(Path::new("/map-1"), &line('0'), NINE).is_some());
}
