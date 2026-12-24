use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;

use super::drawing::{Area, DRAWN, squarified};
use super::held::{Field, Shape};
use super::{FieldFolder, FieldRead, FieldStatus, FolderKind};
use crate::work_status::activity::uncommitted::{
    Change, Uncommitted, UncommittedFile, UncommittedLists,
};
use crate::work_status::step_trail::OpenedFile;
use crate::work_status::tracked_files::{Act, Lists, Unlisted};

const SIZE: (u32, u32) = (932, 754);

/// A repository of 2,000 files: two large root folders, one with folders inside, and small ones.
fn repository() -> Vec<String> {
    let folder = |path: &str, files: usize| -> Vec<String> {
        (0..files)
            .map(|index| format!("{path}/file-{index:04}.ts"))
            .collect()
    };
    [
        folder("src/views", 500),
        folder("src/shared", 400),
        folder("src/tiny", 3),
        folder("docs", 1000),
        folder("notes", 5),
        vec!["README.md".into(), "src/main.ts".into()],
    ]
    .concat()
}

fn lists(names: &[String]) -> Lists {
    let main = (PathBuf::from("/repo"), "main".into(), "1".into());
    let csv = (PathBuf::from("/trees/csv"), "csv".into(), "1".into());
    Lists::default().listing(vec![main, csv], Instant::now(), |_| Ok(Ok(names.to_vec())))
}

fn shape((width, height): (u32, u32)) -> Shape {
    Shape {
        worktree_ids: vec!["csv".into()],
        width,
        height,
    }
}

fn field_of(names: &[String], size: (u32, u32)) -> Field {
    Field::default().followed(lists(names), Arc::default(), shape(size))
}

/// The same page asks again after Git listed `names`.
fn then(field: Field, names: &[String]) -> Field {
    field.followed(lists(names), Arc::default(), shape(SIZE))
}

fn positions(read: &FieldRead) -> Vec<Option<(f64, f64)>> {
    let bytes = STANDARD.decode(&read.positions).expect("base64");
    let (dots, rest) = bytes.as_chunks::<4>();
    assert!(rest.is_empty());
    dots.iter()
        .map(|[x_low, x_high, y_low, y_high]| {
            let at = [[*x_low, *x_high], [*y_low, *y_high]].map(u16::from_le_bytes);
            (at != [u16::MAX; 2]).then(|| (f64::from(at[0]) / 16.0, f64::from(at[1]) / 16.0))
        })
        .collect()
}

/// Where every file's dot stands.
fn places(field: &Field) -> BTreeMap<String, (f64, f64)> {
    positions(&field.answer())
        .into_iter()
        .enumerate()
        .filter_map(|(dot, place)| Some((u32::try_from(dot).unwrap(), place?)))
        .flat_map(|(dot, place)| {
            field
                .names_of(dot)
                .into_iter()
                .map(move |name| (name, place))
        })
        .collect()
}

fn dot_of(field: &Field, path: &str) -> u32 {
    (0..u32::try_from(positions(&field.answer()).len()).unwrap())
        .find(|dot| field.names_of(*dot).iter().any(|name| name == path))
        .expect("the file has a dot")
}

fn holds(folder: &FieldFolder, (x, y): (f64, f64)) -> bool {
    (folder.x..=folder.x + folder.w).contains(&x) && (folder.y..=folder.y + folder.h).contains(&y)
}

#[test]
fn a_treemap_fills_its_area_in_proportion() {
    let area = Area {
        x: 10.0,
        y: 20.0,
        w: 600.0,
        h: 400.0,
    };
    let weights = [60, 60, 40, 30, 20, 20, 10];
    let areas = squarified(&weights, area);
    for (weight, part) in weights.iter().zip(&areas) {
        let share = answer_format::number::of_count(*weight) / 240.0 * area.w * area.h;
        assert!((part.w * part.h - share).abs() < 1e-6, "{part:?}");
        assert!(part.w / part.h < 3.0 && part.h / part.w < 3.0, "{part:?}");
        assert!(part.x >= area.x - 1e-9 && part.x + part.w <= area.x + area.w + 1e-9);
        assert!(part.y >= area.y - 1e-9 && part.y + part.h <= area.y + area.h + 1e-9);
    }
}

#[test]
fn folders_stand_as_plates_and_small_ones_pool() {
    let read = field_of(&repository(), SIZE).answer();
    let plates: Vec<_> = read
        .folders
        .iter()
        .map(|folder| {
            (
                folder.level,
                folder.kind,
                folder.path.as_str(),
                folder.name.as_str(),
                folder.files,
            )
        })
        .collect();
    assert_eq!(
        plates,
        [
            (1, FolderKind::Folder, "docs", "docs", 1000),
            (1, FolderKind::Folder, "src", "src", 904),
            (2, FolderKind::Folder, "src/views", "views", 500),
            (2, FolderKind::Folder, "src/shared", "shared", 400),
            // `src/tiny` with the file beside it.
            (2, FolderKind::Loose, "", "", 4),
            // `notes` with the file at the top.
            (1, FolderKind::Other, "", "", 6),
        ]
    );
    assert_eq!((read.files, read.files_per_dot), (1910, 1));
    assert_eq!(read.status, FieldStatus::Read);
}

#[test]
fn every_dot_stands_in_its_folder_and_a_folder_is_one_run_of_dots() {
    let field = field_of(&repository(), SIZE);
    let read = field.answer();
    let places = positions(&read);
    let run = |folder: &FieldFolder| folder.first_dot..folder.first_dot + folder.dots;
    for folder in &read.folders {
        for dot in run(folder) {
            if let Some(place) = places[dot as usize] {
                assert!(holds(folder, place), "{dot} at {place:?} in {folder:?}");
            }
            for name in field.names_of(dot) {
                assert!(name.starts_with(&folder.path), "{name}");
            }
        }
    }
    let roots: Vec<_> = read.folders.iter().filter(|one| one.level == 1).collect();
    assert_eq!(
        roots.iter().map(|one| one.dots).sum::<u32>(),
        u32::try_from(places.len()).unwrap()
    );
    let src = roots.iter().find(|one| one.path == "src").expect("src");
    let inside: Vec<_> = read.folders.iter().filter(|one| one.level == 2).collect();
    assert_eq!(run(src).start, run(inside[0]).start);
    assert_eq!(run(src).end, run(inside[2]).end);
    assert_eq!(
        read.leaves.iter().map(|leaf| leaf.dots).sum::<u32>(),
        u32::try_from(places.len()).unwrap()
    );
}

#[test]
fn places_hold_when_files_come_go_and_are_renamed() {
    let mut names = repository();
    let field = field_of(&names, SIZE);
    let before = places(&field);
    let first = field.answer().generation;

    names.retain(|name| name != "docs/file-0400.ts" && name != "docs/file-0002.ts");
    let field = then(field, &names);
    let after = places(&field);
    assert_eq!(after.len(), before.len() - 2);
    assert!(after.iter().all(|(name, place)| before[name] == *place));
    assert!(field.answer().generation > first, "two dots became holes");

    names.push("docs/new.ts".into());
    let field = then(field, &names);
    let after = places(&field);
    assert_eq!(
        after["docs/new.ts"], before["docs/file-0002.ts"],
        "the first hole"
    );

    let renamed = names
        .iter_mut()
        .find(|name| *name == "docs/file-0700.ts")
        .expect("planted");
    *renamed = "docs/renamed.ts".into();
    let field = then(field, &names);
    let after = places(&field);
    assert_eq!(
        after["docs/renamed.ts"], before["docs/file-0700.ts"],
        "its own slot, not the hole before it"
    );
    names.extend((0..40).map(|index| format!("docs/spare-{index}.ts")));
    let after = places(&then(field, &names));
    for name in names.iter().filter(|name| before.contains_key(*name)) {
        assert_eq!(after[name], before[name], "{name}");
    }
}

#[test]
fn a_full_grid_is_packed_anew_alone() {
    let mut names = repository();
    let field = field_of(&names, SIZE);
    let before = places(&field);
    names.extend((0..70).map(|index| format!("docs/more-{index}.ts")));
    let after = places(&then(field, &names));
    assert_eq!(after.len(), names.len());
    let moved = |folder: &str| {
        before
            .iter()
            .filter(|(name, place)| name.starts_with(folder) && after[*name] != **place)
            .count()
    };
    assert!(moved("docs/") > 0);
    assert_eq!((moved("src/"), moved("notes/"), moved("README")), (0, 0, 0));
}

#[test]
fn plates_change_only_when_one_appears_goes_or_drifts_past_a_tenth() {
    let boxes = |field: &Field| -> Vec<_> {
        let folders = field.answer().folders;
        folders
            .into_iter()
            .map(|one| (one.path, one.x, one.y, one.w, one.h))
            .collect()
    };
    let more = |files: usize| {
        let mut names = repository();
        names.extend((0..files).map(|index| format!("src/views/more-{index}.ts")));
        names
    };
    let field = field_of(&repository(), SIZE);
    let before = boxes(&field);
    let field = then(field, &more(50));
    assert_eq!(boxes(&field), before, "exactly a tenth");
    assert_ne!(boxes(&then(field, &more(51))), before);

    let mut with_folder = repository();
    with_folder.extend((0..30).map(|index| format!("src/pages/page-{index}.ts")));
    let field = then(field_of(&repository(), SIZE), &with_folder);
    assert!(boxes(&field).iter().any(|one| one.0 == "src/pages"));
    let field = then(field, &repository());
    assert_eq!(boxes(&field), before);
}

/// The plates of a field where `folder` holds `files` of its own beside 5,910 others.
fn plates_with(field: Field, folder: &str, files: usize) -> (Field, Vec<String>) {
    let mut names = repository();
    names.extend((0..4000).map(|index| format!("docs/more-{index}.ts")));
    names.extend((0..files).map(|index| format!("{folder}/own-{index}.ts")));
    let field = then(field, &names);
    let plates = field
        .answer()
        .folders
        .into_iter()
        .map(|plate| plate.path)
        .collect();
    (field, plates)
}

/// `below` and `above` stand on the two sides of a limit, `pooled` and `own` a tenth past it.
#[test]
fn a_folder_at_a_limit_keeps_the_way_it_is_drawn_until_a_tenth_past_it() {
    for (folder, below, above, pooled, own) in [
        ("tools", 65, 66, 57, 75),
        ("src/pages", 20, 21, 17, 24),
        ("tools/inner", 102, 103, 90, 115),
    ] {
        let is_drawn = |plates: &[String]| plates.iter().any(|plate| plate == folder);
        let (field, plates) = plates_with(Field::default(), folder, below);
        assert!(!is_drawn(&plates), "{folder} first drawn at {below}");
        let (field, plates) = plates_with(field, folder, above);
        assert!(!is_drawn(&plates), "{folder} pooled, now {above}");
        let (field, plates) = plates_with(field, folder, own);
        assert!(is_drawn(&plates), "{folder} pooled, now {own}");
        let (field, plates) = plates_with(field, folder, below);
        assert!(is_drawn(&plates), "{folder} drawn, now {below}");
        let (_, plates) = plates_with(field, folder, pooled);
        assert!(!is_drawn(&plates), "{folder} drawn, now {pooled}");

        let (_, plates) = plates_with(Field::default(), folder, above);
        assert!(is_drawn(&plates), "{folder} first drawn at {above}");
    }
}

#[test]
fn a_repository_that_passes_1200_files_by_a_few_keeps_its_field() {
    let names: Vec<String> = (0..1210)
        .map(|index| format!("src/part-{}/file-{index}.ts", index % 400))
        .collect();
    let field = field_of(&names[..1195], SIZE);
    let before = places(&field);
    let after = places(&then(field, &names));
    let stayed = before
        .iter()
        .filter(|(name, place)| after[*name] == **place);
    assert_eq!(stayed.count(), before.len());
}

#[test]
fn in_a_small_repository_the_next_file_moves_nothing() {
    let mut names: Vec<String> = ["src/a.ts", "src/b.ts", "src/c.ts", "docs/a.md", "README.md"]
        .map(String::from)
        .to_vec();
    let field = field_of(&names, SIZE);
    let before = places(&field);
    names.push("src/d.ts".into());
    let after = places(&then(field, &names));
    assert!(before.iter().all(|(name, place)| after[name] == *place));
}

#[test]
fn a_resize_moves_every_dot_and_changes_no_dot_s_file() {
    let field = field_of(&repository(), SIZE);
    let before = field.answer();
    let lists_held = lists(&repository());
    let field = field.followed(lists_held, Arc::default(), shape((588, 574)));
    let after = field.answer();
    assert_eq!(after.generation, before.generation);
    assert_ne!(after.positions, before.positions);
    let runs = |read: &FieldRead| -> Vec<_> {
        let leaves = read.leaves.iter();
        leaves.map(|leaf| (leaf.first_dot, leaf.dots)).collect()
    };
    assert_eq!(runs(&after), runs(&before));
}

#[test]
fn a_dot_stands_for_more_files_when_dots_would_touch() {
    let names: Vec<String> = (0..8000)
        .map(|index| format!("folder-{}/file-{index}.ts", index % 8))
        .collect();
    let field = field_of(&names, (240, 240));
    let read = field.answer();
    assert_eq!(read.files_per_dot, 4);
    assert_eq!(read.files, 8000);
    assert_eq!(field.names_of(0).len(), 4);
    assert!(positions(&read).len() < 2200);
    assert_eq!(places(&field).len(), 8000, "every file has a dot");

    let crowded = field_of(&names, (64, 64));
    assert_eq!(
        crowded.answer().files_per_dot,
        8,
        "the most a dot stands for"
    );

    let wide = field.followed(lists(&names), Arc::default(), shape(SIZE));
    assert_eq!(wide.answer().files_per_dot, 1);
    assert!(wide.answer().generation > read.generation);
}

#[test]
fn a_repository_with_no_file_or_only_root_files_still_answers() {
    let none = field_of(&[], SIZE).answer();
    assert_eq!((none.status, none.files), (FieldStatus::Read, 0));
    assert!(none.folders.is_empty() && none.generation > 0);

    let one = field_of(&["README.md".into()], (64, 64)).answer();
    assert_eq!(one.folders.len(), 1);
    assert_eq!(one.folders[0].kind, FolderKind::Other);
}

#[test]
fn a_path_of_very_many_folders_is_one_more_dot() {
    let deep = format!("{}file.ts", "a/".repeat(200_000));
    let field = field_of(&[deep.clone(), "b.ts".into()], SIZE);
    assert!(places(&field).contains_key(&deep));
}

#[test]
fn names_git_did_not_list_say_so_until_it_does() {
    let main = || vec![(PathBuf::from("/repo"), "main".into(), "1".into())];
    let failed = Lists::default().listing(main(), Instant::now(), |_| Ok(Err(Unlisted::Failed)));
    let mut field = Field::default().followed(failed, Arc::default(), shape(SIZE));
    let read = field.answer();
    assert_eq!((read.status, read.generation), (FieldStatus::Failed, 0));
    assert!(read.left_out.is_empty() && read.positions.is_empty());
    assert_eq!(field.lights(0, None, &[]).generation, 0);

    let mut field = then(field, &repository());
    let lights = field.lights(0, None, &[]);
    assert!(lights.generation > 0, "the page asks the field again");
}

#[test]
fn an_ask_that_finds_nothing_new_lays_nothing_out() {
    let names = repository();
    let held = lists(&names);
    let ask = |field: Field, uncommitted: &Arc<UncommittedLists>, size| {
        let before = DRAWN.get();
        let field = field.followed(held.clone(), Arc::clone(uncommitted), shape(size));
        (field, DRAWN.get() - before)
    };
    let none = Arc::default();
    let (field, layouts) = ask(Field::default(), &none, SIZE);
    assert_eq!(layouts, 1);
    let (field, layouts) = ask(field, &none, SIZE);
    assert_eq!(layouts, 0);
    let known = uncommitted(&[("main", &[("src/main.ts", Change::Edited, Some(9))])]);
    let (field, layouts) = ask(field, &known, SIZE);
    assert_eq!(layouts, 0, "a tracked file was changed");
    let new = uncommitted(&[("main", &[("src/new.ts", Change::Untracked, Some(9))])]);
    let (field, layouts) = ask(field, &new, SIZE);
    assert_eq!(layouts, 1, "a file Git does not track yet takes a dot");
    let (_, layouts) = ask(field, &new, (588, 574));
    assert_eq!(layouts, 1);
}

type Changed<'a> = (&'a str, &'a [(&'a str, Change, Option<i64>)]);

fn uncommitted(worktrees: &[Changed<'_>]) -> Arc<UncommittedLists> {
    let mut lists = UncommittedLists::default();
    for (id, files) in worktrees {
        let files = files
            .iter()
            .map(|(path, change, changed_at_ms)| UncommittedFile {
                path: (*path).into(),
                change: *change,
                changed_at_ms: *changed_at_ms,
            })
            .collect();
        lists
            .by_worktree
            .insert((*id).into(), Arc::new(Uncommitted::Files(files)));
    }
    Arc::new(lists)
}

fn opened(path: &str, pid: u32, subagent: Option<u32>, act: Act, at_ms: i64) -> OpenedFile {
    OpenedFile {
        worktree_id: "csv".into(),
        path: path.into(),
        pid,
        subagent,
        act,
        at_ms,
    }
}

#[test]
fn a_light_says_which_hands_opened_it_and_where_it_is_not_committed() {
    let changed = uncommitted(&[
        (
            "main",
            &[
                ("src/main.ts", Change::Edited, Some(50)),
                ("README.md", Change::Edited, None),
            ],
        ),
        (
            "csv",
            &[
                ("src/main.ts", Change::Edited, Some(70)),
                ("drafts/", Change::Untracked, Some(10)),
            ],
        ),
    ]);
    let mut field = Field::default().followed(lists(&repository()), changed, shape(SIZE));
    let generation = field.answer().generation;
    let acts = [
        opened("src/main.ts", 7, Some(1), Act::Read, 90),
        opened("src/main.ts", 7, None, Act::Change, 80),
        opened("src/main.ts", 7, None, Act::Read, 60),
        opened("src/main.ts", 7, None, Act::Read, 40),
        opened("docs/file-0001.ts", 8, None, Act::Read, 20),
        opened("not/on/the/field.ts", 8, None, Act::Read, 95),
    ];
    let read = field.lights(generation, None, &acts);
    assert!(read.whole);
    let paths: Vec<_> = read
        .lights
        .iter()
        .map(|light| light.path.as_str())
        .collect();
    assert_eq!(
        paths,
        ["src/main.ts", "docs/file-0001.ts", "drafts/", "README.md"]
    );

    let main = &read.lights[0];
    assert_eq!(main.dot, dot_of(&field, "src/main.ts"));
    let hands: Vec<_> = main
        .hands
        .iter()
        .map(|one| (one.hand.subagent, one.read_at_ms, one.changed_at_ms))
        .collect();
    assert_eq!(
        hands,
        [(Some(1), Some(90), None), (None, Some(60), Some(80))]
    );
    let not_committed: Vec<_> = main
        .uncommitted
        .iter()
        .map(|one| (one.worktree_id.as_str(), one.changed_at_ms))
        .collect();
    assert_eq!(not_committed, [("csv", Some(70)), ("main", Some(50))]);
    assert!(!main.is_new && !main.is_folder);
    assert!(read.lights[2].is_new && read.lights[2].is_folder);
    assert_eq!(read.lights[3].uncommitted[0].changed_at_ms, None);
}

#[test]
fn only_an_untracked_or_added_file_is_new_and_a_worktree_counts_once_a_light() {
    let mut names = repository();
    names.push("docs/added.ts".into());
    let changed = uncommitted(&[
        (
            "main",
            &[
                ("drafts.md", Change::Untracked, Some(90)),
                ("docs/added.ts", Change::Added, Some(80)),
                ("docs/staged-now.ts", Change::Added, Some(70)),
                ("README.md", Change::Untracked, Some(60)),
                ("docs/gone.ts", Change::Removed, None),
                ("docs/file-0001.ts", Change::Removed, None),
                ("docs/not-listed.ts", Change::Edited, Some(50)),
            ],
        ),
        (
            "csv",
            &[
                ("docs/added.ts", Change::Added, Some(80)),
                ("src/main.ts", Change::Added, Some(40)),
                ("src/main.ts", Change::Untracked, Some(40)),
            ],
        ),
    ]);
    let mut field = Field::default().followed(lists(&names), changed, shape(SIZE));
    assert!(!places(&field).contains_key("docs/gone.ts"));
    let generation = field.answer().generation;
    let read = field.lights(generation, None, &[]);
    let lights: Vec<_> = read
        .lights
        .iter()
        .map(|light| (light.path.as_str(), light.is_new, light.uncommitted.len()))
        .collect();
    assert_eq!(
        lights,
        [
            ("drafts.md", true, 1),
            ("docs/added.ts", true, 2),
            ("docs/staged-now.ts", true, 1),
            // Tracked in `csv`, where it is not a change: some commit holds it.
            ("README.md", false, 1),
            ("src/main.ts", false, 1),
        ]
    );
}

#[test]
fn an_answer_carries_only_what_changed_since_the_one_before() {
    let mut field = field_of(&repository(), SIZE);
    let generation = field.answer().generation;
    let main = opened("src/main.ts", 7, None, Act::Read, 10);
    let readme = opened("README.md", 7, None, Act::Read, 20);
    let note = opened("notes/file-0001.ts", 7, None, Act::Read, 30);
    let first = field.lights(generation, None, &[main.clone(), readme.clone()]);
    assert_eq!((first.whole, first.lights.len()), (true, 2));

    let same = field.lights(
        generation,
        Some(first.serial),
        &[main.clone(), readme.clone()],
    );
    assert!(!same.whole && same.lights.is_empty() && same.gone.is_empty());
    assert_eq!(same.serial, first.serial);

    let next = field.lights(
        generation,
        Some(first.serial),
        &[note.clone(), main.clone()],
    );
    assert_eq!(next.lights.len(), 1);
    assert_eq!(next.lights[0].path, "notes/file-0001.ts");
    assert_eq!(next.gone, ["README.md"]);
    let missed = field.lights(
        generation,
        Some(first.serial),
        &[note.clone(), main.clone()],
    );
    assert_eq!(
        (missed.lights.len(), missed.gone.len()),
        (1, 1),
        "asked again"
    );

    let back = field.lights(generation, Some(next.serial), &[note, main, readme]);
    assert_eq!(back.lights.len(), 1);
    assert!(back.gone.is_empty());

    for stale in [None, Some(0), Some(first.serial - 1), Some(u64::MAX)] {
        let whole = field.lights(generation, stale, &[]);
        assert!(whole.whole && whole.gone.is_empty(), "{stale:?}");
    }
}

#[test]
fn an_older_generation_gets_no_light_and_the_next_answer_is_whole() {
    let mut field = field_of(&repository(), SIZE);
    let before = field.answer().generation;
    let main = [opened("src/main.ts", 7, None, Act::Read, 10)];
    let first = field.lights(before, None, &main);
    let mut names = repository();
    names.push("docs/new.ts".into());
    let mut field = then(field, &names);
    let old = field.lights(before, Some(first.serial), &main);
    assert!(old.generation > before);
    assert!(!old.whole && old.lights.is_empty());
    let new = field.lights(old.generation, Some(first.serial), &main);
    assert!(new.whole);
    assert_eq!(new.lights[0].dot, dot_of(&field, "src/main.ts"));
}

#[test]
fn at_most_two_thousand_files_are_lit_and_a_longer_uncommitted_list_is_left_out() {
    let names: Vec<String> = (0..2500).map(|index| format!("src/{index}.ts")).collect();
    let files: Vec<_> = names
        .iter()
        .zip(1..)
        .map(|(name, at)| (name.as_str(), Change::Edited, Some(at)))
        .collect();
    let mut changed = Arc::unwrap_or_clone(uncommitted(&[("main", &files)]));
    changed
        .by_worktree
        .insert("csv".into(), Arc::new(Uncommitted::TooMany));
    let mut field = Field::default().followed(lists(&names), Arc::new(changed), shape(SIZE));
    let generation = field.answer().generation;
    let read = field.lights(generation, None, &[]);
    assert_eq!((read.lights.len(), read.more), (2000, 500));
    assert_eq!(read.lights[0].path, "src/2499.ts");
    assert_eq!(read.left_out, ["csv"]);
}

#[cfg(windows)]
#[test]
fn windows_reads_no_names() {
    use super::{lights, read};
    let budget = atlas_contract::Budget::of(std::time::Duration::from_mins(1));
    let folder = tempfile::tempdir().expect("a temporary folder");
    let made = std::process::Command::new("git")
        .args(["init", "-q"])
        .current_dir(folder.path())
        .status();
    assert!(made.expect("git runs").success());
    assert_eq!(read(folder.path(), &[], 932, 754, &budget), Ok(None));
    assert_eq!(lights(folder.path(), 0, None, &budget), Ok(None));
}

#[cfg(not(windows))]
mod planted {
    //! The three reads against a repository of two worktrees, through Git.

    use std::fs;
    use std::path::Path;
    use std::process::Command;

    use std::time::Duration;

    use atlas_contract::{Budget, Late};

    use super::*;
    use crate::work_status::activity::{self, WorktreeActivity};
    use crate::work_status::field::FieldLightsRead;
    use crate::work_status::field::held::{self, ASKING, forget_unless_asked, names};
    use crate::work_status::tracked_files::current;

    fn unhurried() -> Budget {
        Budget::of(Duration::from_mins(1))
    }

    fn read_activity(root: &Path, id: &str, base: Option<&str>) -> Option<WorktreeActivity> {
        activity::read_activity(root, id, base, &unhurried()).expect("in time")
    }

    fn read(root: &Path, ids: &[String], width: u32, height: u32) -> Option<FieldRead> {
        held::read(root, ids, width, height, &unhurried()).expect("in time")
    }

    fn lights(root: &Path, generation: u64, since: Option<u64>) -> Option<FieldLightsRead> {
        held::lights(root, generation, since, &unhurried()).expect("in time")
    }

    fn git(folder: &Path, arguments: &[&str]) {
        let ended = Command::new("git")
            .args([
                "-c",
                "user.email=test@example.invalid",
                "-c",
                "user.name=atlas test",
            ])
            .args(["-c", "commit.gpgsign=false"])
            .args(arguments)
            .current_dir(folder)
            .output()
            .expect("git runs");
        assert!(ended.status.success(), "git {arguments:?}");
    }

    fn write(folder: &Path, name: &str, text: &str) {
        let path = folder.join(name);
        fs::create_dir_all(path.parent().expect("a folder")).expect("the folder is made");
        fs::write(path, text).expect("the file is written");
    }

    /// `main` with a hundred files, and a worktree `csv` of it beside.
    fn plant(folder: &Path) -> (PathBuf, PathBuf) {
        let root = crate::verbatim::canonicalize(folder).expect("a real folder");
        let (main, csv) = (root.join("main"), root.join("csv"));
        fs::create_dir_all(&main).expect("the folder is made");
        git(&main, &["init", "-q", "-b", "main"]);
        for index in 0..100 {
            write(&main, &format!("src/file-{index:02}.ts"), "one");
        }
        git(&main, &["add", "."]);
        git(&main, &["commit", "-qm", "base"]);
        git(&main, &["worktree", "add", "-q", "-b", "csv", "../csv"]);
        (main, csv)
    }

    #[test]
    fn files_uncommitted_in_two_worktrees_are_ringed_past_the_sixty_a_row_shows() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let (main, csv) = plant(folder.path());
        // 63 files changed in one worktree and 70 in the other: seven of them are in both.
        for index in 0..63 {
            write(&csv, &format!("src/file-{index:02}.ts"), "two");
        }
        for index in 56..100 {
            write(&main, &format!("src/file-{index:02}.ts"), "two");
        }
        for index in 0..26 {
            write(&main, &format!("drafts-{index:02}.md"), "new");
        }
        let ids = ["csv".to_string()];
        for (id, changed) in [("main", 70), ("csv", 63)] {
            let activity = read_activity(&main, id, None).expect("the worktree reads");
            assert_eq!(activity.uncommitted, Some(changed));
            assert_eq!(activity.files.len(), changed as usize);
        }
        let field = read(&main, &ids, 932, 754).expect("the field reads");
        assert_eq!(field.files, 126, "the new files have a dot");
        let lit = lights(&main, field.generation, None).expect("the lights read");
        assert_eq!(lit.lights.len(), 126);
        let mut ringed: Vec<_> = lit
            .lights
            .iter()
            .filter(|light| light.uncommitted.len() > 1)
            .map(|light| light.path.clone())
            .collect();
        ringed.sort();
        let both: Vec<_> = (56..63)
            .map(|index| format!("src/file-{index:02}.ts"))
            .collect();
        assert_eq!(ringed, both);
        assert_eq!(lit.lights.iter().filter(|light| light.is_new).count(), 26);
    }

    #[test]
    fn no_name_of_an_unlit_file_leaves_rust_unasked_and_none_stays_once_forgotten() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let (main, csv) = plant(folder.path());
        write(&csv, "src/file-01.ts", "two");
        read_activity(&main, "csv", None).expect("the worktree reads");
        let ids = ["csv".to_string(), "../csv".into(), "absent".into()];
        let field = read(&main, &ids, 932, 754).expect("the field reads");
        let lit = lights(&main, field.generation, None).expect("the lights read");
        let sent = serde_json::to_string(&(&field, &lit)).expect("serializes");
        assert_eq!(sent.matches("file-").count(), 1, "the lit one alone");
        assert!(!format!("{field:?}{lit:?}").contains("file-"));

        let named = |dot| names(&main, field.generation, dot);
        assert_eq!(named(0), Some(vec!["src/file-00.ts".into()]));
        assert_eq!(named(u32::MAX), Some(vec![]));
        assert_eq!(names(&main, field.generation + 1, 0), None);
        assert_eq!(names(&csv, field.generation, 0), None, "another repository");
        let opened = csv.join("src/file-01.ts");
        assert!(current(&main).resolve(&opened).is_some());

        forget_unless_asked();
        assert!(current(&main).resolve(&opened).is_none());
        assert_eq!(named(0), None);
        let after = lights(&main, field.generation, Some(lit.serial)).expect("answers");
        assert_eq!((after.generation, after.lights.len()), (0, 0));
    }

    #[test]
    fn a_new_file_reaches_the_page_as_a_newer_generation_of_its_lights() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let (main, csv) = plant(folder.path());
        let ids = ["csv".to_string()];
        let field = read(&main, &ids, 932, 754).expect("the field reads");
        write(&csv, "src/new.ts", "new");
        read_activity(&main, "csv", None).expect("the worktree reads");
        let lit = lights(&main, field.generation, None).expect("the lights read");
        assert!(lit.generation > field.generation);
        let again = read(&main, &ids, 932, 754).expect("the field reads");
        assert_eq!(again.generation, lit.generation);
        assert_eq!(again.files, field.files + 1);
    }

    #[test]
    fn a_file_moved_or_only_untracked_again_is_one_light_with_no_ring() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let (main, csv) = plant(folder.path());
        git(&main, &["rm", "-q", "--cached", "src/file-01.ts"]);
        git(&main, &["mv", "src/file-02.ts", "src/moved.ts"]);
        fs::remove_file(main.join("src/file-03.ts")).expect("the file is there");
        read_activity(&main, "main", None).expect("the main checkout reads");
        let field = read(&main, &[], 932, 754).expect("the field reads");
        assert_eq!(field.files, 100, "the moved file's old name has no dot");
        let lit = lights(&main, field.generation, None).expect("the lights read");
        let mut lights: Vec<_> = lit
            .lights
            .iter()
            .map(|light| (light.path.as_str(), light.uncommitted.len()))
            .collect();
        lights.sort_unstable();
        assert_eq!(lights, [("src/file-01.ts", 1), ("src/moved.ts", 1)]);
        assert!(csv.join("src/file-02.ts").exists());
    }

    #[test]
    fn a_late_ask_leaves_the_field_the_page_holds_as_it_was() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let (main, _) = plant(folder.path());
        let field = read(&main, &[], 932, 754).expect("the field reads");
        let late = Budget::of(Duration::ZERO);
        let both = ["csv".to_string()];
        assert_eq!(held::read(&main, &both, 932, 754, &late), Err(Late));
        assert_eq!(
            held::lights(&main, field.generation, None, &late),
            Err(Late)
        );
        let lit = lights(&main, field.generation, None).expect("the lights read");
        assert_eq!(lit.generation, field.generation);
    }

    /// `csv`'s index never opens, so Git lists the main checkout alone.
    #[test]
    fn a_worktree_git_cannot_list_in_time_is_left_out_of_a_field_that_still_answers() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let (main, _) = plant(folder.path());
        let index = main.join(".git/worktrees/csv/index");
        fs::remove_file(&index).expect("removed");
        crate::directory_handles::make_fifo(&index);
        let budget = Budget::of(Duration::from_secs(3));
        let field = held::read(&main, &["csv".to_string()], 932, 754, &budget);
        let in_time = budget.left();
        let field = field
            .expect("the field of the main checkout")
            .expect("a repository");
        assert!(in_time.is_ok(), "the field went after the caller was told");
        assert_eq!(field.left_out, ["csv"]);
        assert!(!field.positions.is_empty());
    }

    #[test]
    fn while_git_runs_for_one_ask_lights_answers_busy_and_no_name_is_forgotten() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let (main, _) = plant(folder.path());
        let field = read(&main, &[], 932, 754).expect("the field reads");
        let asking = ASKING.lock().expect("no other ask");
        let (send, answered) = std::sync::mpsc::channel();
        let asked = main.clone();
        std::thread::spawn(move || send.send(lights(&asked, field.generation, None)));
        let answer = answered.recv_timeout(std::time::Duration::from_secs(5));
        assert_eq!(answer.expect("no wait for the other ask"), None);
        forget_unless_asked();
        assert!(names(&main, field.generation, 0).is_some());
        drop(asking);
        forget_unless_asked();
        assert_eq!(names(&main, field.generation, 0), None);
    }
}
