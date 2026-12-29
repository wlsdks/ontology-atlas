//! What each act of Auto-pull can change in a test, for the crash at each step.

use act_door::{CatalogueBuilder, Door};
use serde_json::json;

use super::Scene;
use super::branch_scenes::git;
use crate::git_auto_pull::{AutoPull, register};
use crate::test_folder::TestFolder;

/// `act` on a repository whose origin has one commit more, and whose `main` no folder has open.
pub(super) fn pull_scene(act: &str, door: Door) -> Scene {
    let folder = TestFolder::canonical("auto-pull-acts");
    let (work, data) = (folder.join("work"), folder.join("data"));
    std::fs::create_dir(&data).unwrap();
    test_git_settings::repository(&work, &test_git_settings::TESTER);
    git(&work, &["commit", "-q", "--allow-empty", "-m", "start"]);
    git(&work, &["switch", "-q", "-c", "feat/x"]);
    git(&work, &["commit", "-q", "--allow-empty", "-m", "theirs"]);
    git(&work, &["update-ref", "refs/remotes/origin/main", "HEAD"]);
    git(&work, &["remote", "add", "origin", "../origin.git"]);
    git(&work, &["config", "branch.main.remote", "origin"]);
    git(&work, &["config", "branch.main.merge", "refs/heads/main"]);
    let switches = data.join("git-auto-pull.json");
    let is_set = act == "auto_pull_set";
    let mut input = json!({ "vaultPath": work });
    if is_set {
        input["isOn"] = json!(true);
    } else {
        let mut on = json!({ "format": 1, "repositories": {} });
        let repository = work.join(".git").to_string_lossy().into_owned();
        let address = ::confined_files::sha256_hex(b"../origin");
        on["repositories"][repository] =
            json!({ "folder": work, "branch": "main", "address": address });
        std::fs::write(&switches, on.to_string()).unwrap();
    }
    let agent_in = Box::new(|_: &std::path::Path| None);
    let pull = AutoPull::new(Some(&data), door.clone(), agent_in);
    let mut catalogue = CatalogueBuilder::with_door(door);
    register(&mut catalogue, &pull);
    let main = work.join(".git/refs/heads/main");
    Scene {
        catalogue,
        input,
        flips: if is_set { switches } else { main },
        keeps: Box::new(folder),
    }
}
