//! What the switch that lets Atlas ask GitHub by itself can change in a test, for the crash at each step.

use act_door::{CatalogueBuilder, Door};
use serde_json::json;

use super::Scene;
use super::branch_scenes::git;
use crate::test_folder::TestFolder;

/// The switch goes on for a repository whose origin is on GitHub; no request leaves for that.
pub(super) fn follow_scene(door: Door) -> Scene {
    let folder = TestFolder::canonical("github-follow-acts");
    let (work, data) = (folder.join("work"), folder.join("data"));
    std::fs::create_dir(&data).unwrap();
    test_git_settings::repository(&work, &test_git_settings::TESTER);
    git(&work, &["commit", "-q", "--allow-empty", "-m", "start"]);
    let address = "https://github.com/example/shop.git";
    git(&work, &["remote", "add", "origin", address]);
    let mut catalogue = CatalogueBuilder::with_door(door);
    crate::register_github_follow_in(&data, &mut catalogue);
    Scene {
        catalogue,
        input: json!({ "vaultPath": work, "isOn": true }),
        flips: data.join("github-follow.json"),
        keeps: Box::new(folder),
    }
}
