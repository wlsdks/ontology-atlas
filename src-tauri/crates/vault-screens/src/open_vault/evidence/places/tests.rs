use std::sync::Arc;
use std::sync::mpsc::channel;
use std::time::Duration;

use open_folder::{Cancellation, FolderEvent, FolderMessage};

use super::*;
use crate::open_vault::evidence::tests::{PAY, commit};

/// The app says nothing of a place when the window went on to another state of its folder.
#[test]
fn a_file_has_its_place_on_the_map_the_window_holds_at_that_revision_alone() {
    let root = test_folder::TestFolder::canonical("places");
    let repo = root.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    test_git_settings::repository(&repo, &[]);
    let files = [("map/capabilities/pay.md", PAY), ("src/pay.ts", "pay(1)\n")];
    commit(&repo, 1, &files);
    let folders = HeldFolders::default();
    let vault = granted_vault::GrantedVault::at(&repo.join("map"))
        .open()
        .unwrap();
    let (sender, inbox) = channel();
    let receiver = move |message: FolderMessage| {
        let _ = sender.send(message);
    };
    let cancellation = Arc::new(Cancellation::default());
    let window = "places";
    folders
        .start(window, vault, 9, cancellation, Box::new(receiver))
        .unwrap();
    let next = || {
        inbox
            .recv_timeout(Duration::from_secs(20))
            .expect("a message")
    };
    while !matches!(next().event, FolderEvent::Ready) {}

    let map = HeldMap {
        open_id: 9,
        revision: 1,
        look: 0,
    };
    let asked = ["src/pay.ts", "src/cart.ts"];
    let asked = asked.map(|name| vec![repo.join(name).to_string_lossy().into_owned()]);
    let pay = Placing::Concept {
        concept: "capability:pay".into(),
        note: "capabilities/pay".into(),
    };
    assert_eq!(
        placed(&folders, window, map, &asked),
        Some(vec![pay, Placing::Nowhere])
    );
    let another = HeldMap { revision: 2, ..map };
    assert_eq!(placed(&folders, window, another, &asked), None);

    let concepts = ["capabilities/pay", "capabilities/gone"].map(str::to_string);
    let told = files_and_code(&folders, window, map, &asked, &concepts).unwrap();
    let lies_in: Vec<&[String]> = told.files.iter().map(|one| &*one.lies_in).collect();
    assert_eq!(lies_in, [&concepts[..1], &[]]);
    let code = confined_files::real_path(&repo).unwrap().join("src/pay.ts");
    let code_of = HashMap::from([(concepts[0].clone(), vec![code])]);
    assert_eq!(
        told.code_of, code_of,
        "what the map does not have is left out"
    );
}
