//! The folders no window has a question about, and the one that lies inside a project.

use std::sync::atomic::Ordering;

use folder_projects::{Ended, Facts, Look, Stage, look_in};

use crate::plant::{Planted, cloned, looking};

#[test]
fn a_repository_a_code_folder_a_map_and_documents_open_as_they_are() {
    let planted = Planted::new();
    planted.repository("repository", "", &[]);
    planted.repository("repository/inner", "", &[]);
    planted.file("package/package.json", "{}");
    planted.file("package/services/cart/package.json", "{}");
    planted.file("package/services/pay/package.json", "{}");
    planted.folder("map/.ontology-atlas");
    planted.folder("kept/docs/ontology/.ontology-atlas");
    planted.file("documents/2026/letter.pdf", "");
    planted.folder("empty");
    for folder in ["repository", "package", "map", "kept", "documents", "empty"] {
        assert_eq!(planted.look_at(folder), Look::Whole, "{folder}");
    }
}

#[test]
fn a_folder_with_one_project_names_it_and_one_with_none_says_how_far_it_looked() {
    let planted = Planted::new();
    planted.repository("one/a/shop", "", &[]);
    planted.folder("none/a/b");
    planted.folder("none/c");
    let path = planted.at("one/a/shop").to_string_lossy().into_owned();
    assert_eq!(planted.look_at("one"), Look::One { path });
    assert_eq!(planted.found_nothing("none").looked, 4);
    assert_eq!(planted.look_at("not-there"), Look::Gone);
}

#[test]
fn a_folder_inside_a_project_names_that_project() {
    let planted = Planted::new();
    planted.repository("shop", "", &[]);
    planted.folder("shop/src/cart/pay");
    let mut inside = looking(&planted.at("shop/src/cart"));
    inside.home = Some(planted.top());
    let shop = Look::Inside {
        path: planted.at("shop").to_string_lossy().into_owned(),
        name: "shop".into(),
    };
    assert_eq!(look_in(&inside, &mut |_| {}).look, shop);
    // A repository of the person's settings in their own folder holds none of their projects.
    inside.home = Some(planted.at("shop"));
    let look = look_in(&inside, &mut |_| {}).look;
    assert!(matches!(look, Look::Nothing { .. }), "{look:?}");
}

#[cfg(unix)]
#[test]
fn a_home_that_is_named_through_a_link_is_the_same_home() {
    let planted = Planted::new();
    planted.repository("home", "", &[]);
    planted.folder("home/dev/x");
    std::os::unix::fs::symlink(planted.at("home"), planted.at("alias")).expect("a link");
    let mut picked = looking(&planted.at("home/dev"));
    picked.home = Some(planted.at("alias"));
    let look = look_in(&picked, &mut |_| {}).look;
    assert!(matches!(look, Look::Nothing { .. }), "{look:?}");
}

#[test]
fn a_lone_checkout_whose_repository_is_elsewhere_is_shown_before_it_opens() {
    let planted = Planted::new();
    planted.file("only/part/.git", "gitdir: /gone/.git/modules/part\n");
    let look = planted.look_at("only");
    assert!(
        matches!(&look, Look::Several { found } if found.projects.len() == 1),
        "{look:?}"
    );
}

#[test]
fn projects_deeper_than_a_look_goes_are_said_to_be_missing() {
    let planted = Planted::new();
    planted.repository("deep/a/b/c/d/five", "", &[]);
    assert!(planted.found_nothing("deep").is_deeper);
    planted.repository("deep/one", "", &[]);
    let look = planted.look_at("deep");
    let one_and_more = |look: &Look| matches!(look, Look::Several { found } if found.projects.len() == 1 && found.is_deeper);
    assert!(one_and_more(&look), "{look:?}");
    // Documents may go as deep as they like.
    planted.file("letters/2026/1/2/3/a.pdf", "");
    planted.file("letters/2026/b.pdf", "");
    assert_eq!(planted.look_at("letters"), Look::Whole);
}

#[test]
fn a_look_that_is_stopped_ends_with_what_it_has() {
    let planted = Planted::new();
    for name in ["a", "b", "c"] {
        planted.repository(name, "", &[cloned(name, 1)]);
    }
    let looking = looking(&planted.top());
    let stop = looking.is_stopped.clone();
    let mut told = 0;
    let look = look_in(&looking, &mut |_| {
        told += 1;
        stop.store(true, Ordering::Relaxed);
    })
    .look;
    let Look::Several { found } = look else {
        panic!("{look:?}");
    };
    let ended = Ended::Stopped;
    assert_eq!((found.stage, told), (Stage::Done { ended }, 1));
    assert_eq!(found.projects.len(), 3);
    assert!(
        found
            .projects
            .iter()
            .all(|project| project.facts == Facts::NotRead)
    );
}
