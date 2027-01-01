//! What the switch for asking GitHub changes in a test, for the crash at each step.

use act_door::{CatalogueBuilder, Door};
use serde_json::json;

use super::Scene;
use super::branch_scenes::git;
use crate::test_folder::TestFolder;

/// The switch of a repository whose origin is on GitHub. Nothing asks there: no page follows it.
pub(super) fn follow_scene(door: Door) -> Scene {
    let folder = TestFolder::canonical("follow-acts");
    let (work, data) = (folder.join("work"), folder.join("data"));
    std::fs::create_dir(&data).unwrap();
    test_git_settings::repository(&work, &test_git_settings::TESTER);
    let origin = "https://github.com/example/shop.git";
    git(&work, &["remote", "add", "origin", origin]);
    let mut catalogue = CatalogueBuilder::with_door(door);
    crate::register_git_reads_beside(&data, &mut catalogue);
    Scene {
        catalogue,
        input: json!({ "vaultPath": work, "isOn": true }),
        flips: data.join("github-follow.json"),
        keeps: Box::new(folder),
    }
}
