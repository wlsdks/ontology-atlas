//! A repository can have a name of its own before any account is chosen. A choice writes over it, and
//! the list keeps it.

use super::*;

const LIST: &str = "git-accounts.json";

fn listed(id: &str) -> Value {
    json!({ "kind": "listed", "id": id })
}

/// Named in its own settings, with one account on the list.
fn named_by_itself(label: &str) -> (World, String) {
    let world = World::new(label);
    world.origin("git@github.com:acme/app.git");
    world.repo.git(&["config", "user.name", "Kim Minji"]);
    world
        .repo
        .git(&["config", "user.email", "minji@studio.example"]);
    let work = world.add("Work", "kim@work.example", &as_computer());
    (world, work)
}

impl World {
    fn did(&self, account: &Value) -> Value {
        self.chosen_in(&self.repo.work, account, None).unwrap()
    }

    fn labels(&self) -> Vec<String> {
        let here = self.here();
        let accounts = here["accounts"].as_array().unwrap().iter();
        let label = |row: &Value| row["account"]["label"].as_str().unwrap().to_string();
        accounts.map(label).collect()
    }
}

#[test]
fn a_choice_keeps_the_name_the_repository_had_and_it_can_be_chosen_again() {
    let (mut world, work) = named_by_itself("earlier-name");
    assert_eq!(world.here()["chosen"], json!({ "kind": "own" }));
    let did = world.did(&listed(&work));
    assert_eq!(did["earlierName"], "Studio");
    assert_eq!(did["losesSignIn"], false);
    assert_eq!(world.labels(), ["Work", "Studio"]);
    let kept = world.here()["accounts"][1]["account"].clone();
    assert_eq!(kept["name"], "Kim Minji");
    assert_eq!(kept["email"], "minji@studio.example");
    assert_eq!(kept["signsIn"], as_computer());

    world.put_back(did["undo"].as_u64().unwrap()).unwrap();
    assert_eq!(world.own("user.email").unwrap(), "minji@studio.example");
    assert_eq!(world.labels(), ["Work", "Studio"], "Undo leaves it");

    for _ in ["once", "twice"] {
        world.did(&listed(&work));
    }
    assert_eq!(world.labels(), ["Work", "Studio"]);
    world.starts_again();
    world.choose(kept["id"].as_str().unwrap()).unwrap();
    assert_eq!(world.own("user.name").unwrap(), "Kim Minji");
    assert_eq!(world.own("user.email").unwrap(), "minji@studio.example");
}

#[test]
fn this_computers_default_keeps_it_too_and_a_name_that_is_the_default_is_not_kept() {
    let (world, work) = named_by_itself("earlier-default");
    let did = world.did(&json!({ "kind": "this-computers" }));
    assert_eq!(did["earlierName"], "Studio");
    assert_eq!(world.labels(), ["Work", "Studio"]);

    world.repo.git(&["config", "user.name", "Kim"]);
    world
        .repo
        .git(&["config", "user.email", "kim@home.example"]);
    assert_eq!(world.did(&listed(&work))["earlierName"], json!(null));
    assert_eq!(world.labels(), ["Work", "Studio"]);
}

#[test]
fn a_sign_in_of_the_repositorys_own_is_told_to_come_back_by_undo_alone() {
    let (world, work) = named_by_itself("earlier-sign-in");
    world.repo.git(&["config", "core.sshCommand", "ssh -v"]);
    let did = world.did(&listed(&work));
    assert_eq!(did["earlierName"], "Studio");
    assert_eq!(did["losesSignIn"], true);
    assert_eq!(world.own("core.sshCommand"), None);
    world.put_back(did["undo"].as_u64().unwrap()).unwrap();
    assert_eq!(world.own("core.sshCommand").unwrap(), "ssh -v");
}

#[test]
fn each_kept_name_gets_a_label_of_its_own() {
    let (world, _) = named_by_itself("earlier-label");
    let other = world.add("studio", "kim@other.example", &as_computer());
    assert_eq!(world.did(&listed(&other))["earlierName"], "Studio 2");
}

#[test]
fn an_atlas_that_stopped_after_keeping_it_does_not_keep_it_again() {
    let (world, work) = named_by_itself("earlier-stopped");
    let config = world.config();
    world.did(&listed(&work));
    // As if it had stopped with the list written and the settings not.
    fs::write(world.repo.config(), config).unwrap();
    let file = data_folder().join(LIST);
    let mut list: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    list["repositories"] = json!({});
    fs::write(&file, list.to_string()).unwrap();
    world.did(&listed(&work));
    assert_eq!(world.labels(), ["Work", "Studio"]);
}

#[test]
fn a_choice_that_is_refused_or_has_no_room_for_it_changes_nothing() {
    let (world, work) = named_by_itself("earlier-room");
    world
        .repo
        .git(&["config", "extensions.worktreeConfig", "true"]);
    world
        .repo
        .git(&["config", "--worktree", "core.sshCommand", "ssh -v"]);
    let overruled = Err("git-account-settings-overruled".into());
    assert_eq!(world.choose(&work), overruled);
    assert_eq!(world.labels(), ["Work"]);
    world
        .repo
        .git(&["config", "--worktree", "--unset", "core.sshCommand"]);

    for number in 1..50 {
        let email = format!("kim@client-{number}.example");
        world.add(&format!("Client {number}"), &email, &as_computer());
    }
    let (config, file) = (world.config(), data_folder().join(LIST));
    let full = fs::read(&file).unwrap();
    assert_eq!(world.choose(&work), Err("git-account-earlier-name".into()));
    assert_eq!(fs::read(&file).unwrap(), full);
    for (text, code) in [
        ("{", "git-accounts-damaged"),
        (r#"{"format":2}"#, "git-accounts-newer"),
    ] {
        fs::write(&file, text).unwrap();
        assert_eq!(world.choose_default(), Err(code.into()));
        assert_eq!(fs::read_to_string(&file).unwrap(), text);
    }
    assert_eq!(world.config(), config);
}
