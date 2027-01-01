//! What each act on Git accounts can change in a test, for the crash at each step.

use act_door::{CatalogueBuilder, Door, Turns};
use serde_json::json;
use test_acts::Acts;
use tokio::runtime::Builder;

use super::branch_scenes::git;
use super::{MINT, Scene};
use crate::git_review::git_accounts::GitAccounts;
use crate::git_review::git_accounts::operations::register;
use crate::test_folder::TestFolder;

const ACCOUNT: &str = "6f3d1f0e-52a7-4a53-9b0a-0d1f7c6f2a11";

/// `act` on a repository that names a key itself, with one account on the list.
pub(super) fn account_scene(act: &str, door: Door) -> Scene {
    let folder = TestFolder::canonical("account-acts");
    let (work, data, key) = (folder.join("work"), folder.join("data"), folder.join("key"));
    std::fs::create_dir(&data).unwrap();
    std::fs::write(&key, "").unwrap();
    #[cfg(unix)]
    std::fs::set_permissions(&key, std::os::unix::fs::PermissionsExt::from_mode(0o600)).unwrap();
    test_git_settings::repository(&work, &test_git_settings::TESTER);
    let names_key = format!(
        "ssh -i '{}' -o IdentityFile=none -o IdentitiesOnly=yes -o ControlPath=none",
        key.display()
    );
    if act == "git_key_accept" {
        git(&work, &["config", "core.sshCommand", &names_key]);
    }
    let list = data.join("git-accounts.json");
    let account = json!({
        "id": ACCOUNT, "label": "Work", "name": "Kim", "email": "kim@work.example",
        "signsIn": { "by": "computer" },
    });
    let kept = json!({ "format": 1, "accounts": [account], "repositories": {} });
    std::fs::write(&list, kept.to_string()).unwrap();
    let accounts = GitAccounts::new(Some(&data));
    let config = work.join(".git/config");
    let choose = json!({
        "vaultPath": work, "account": { "kind": "listed", "id": ACCOUNT }, "address": null,
    });
    let (input, flips) = match act {
        "git_account_choose" => (choose, config),
        "git_account_put_back" => {
            let earlier = Door::with_log_in(folder.join("earlier"), Turns::shared_with_nobody());
            let mut catalogue = CatalogueBuilder::with_door(earlier);
            register(&mut catalogue, &accounts);
            let acts = Acts::of(catalogue, Builder::new_multi_thread(), || MINT.caller());
            let offer = acts.offer("git_account_choose", &choose).unwrap();
            let ended = acts.pressed(&offer).unwrap();
            let undo = &ended[0]["did"]["undo"];
            (json!({ "vaultPath": work, "undo": undo }), config)
        }
        "git_account_remove" => (json!({ "id": ACCOUNT }), list),
        "git_account_save" => {
            let typed = json!({
                "id": ACCOUNT, "label": "Acme", "name": "Kim", "email": "kim@acme.example",
                "signsIn": { "kind": "computer" },
            });
            (json!({ "account": typed }), list)
        }
        _ => {
            let input = json!({ "vaultPath": work, "key": key });
            (input, data.join("git-accepted-keys.json"))
        }
    };
    let mut catalogue = CatalogueBuilder::with_door(door);
    register(&mut catalogue, &accounts);
    Scene {
        catalogue,
        input,
        flips,
        keeps: Box::new(folder),
    }
}
