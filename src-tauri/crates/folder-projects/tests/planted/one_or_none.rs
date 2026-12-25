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
    assert_eq!(planted.look_at("none"), Look::Nothing { looked: 4 });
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
    assert_eq!(look_in(&inside, &mut |_| {}), shop);
    // A repository of the person's settings in their own folder holds none of their projects.
    inside.home = Some(planted.at("shop"));
    assert_eq!(look_in(&inside, &mut |_| {}), Look::Nothing { looked: 2 });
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
    });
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
