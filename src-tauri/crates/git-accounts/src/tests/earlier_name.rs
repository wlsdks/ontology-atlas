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

    fn is_named(&self, name: &str, email: &str) {
        self.repo.git(&["config", "user.name", name]);
        self.repo.git(&["config", "user.email", email]);
    }

    /// Chooses the account, which keeps nothing, and Undo brings the same settings again.
    fn comes_back_by_undo_alone(&self, account: &str, what: &str) {
        let (labels, config) = (self.labels(), self.config());
        let did = self.did(&listed(account));
        assert_eq!(did["earlierName"], json!(null), "{what}");
        assert_eq!(did["onlyByUndo"], "name", "{what}");
        assert_eq!(self.labels(), labels, "{what}");
        let back = self.put_back(did["undo"].as_u64().unwrap()).unwrap();
        assert_eq!(back["staysListed"], json!(null), "{what}");
        assert_eq!(self.config(), config, "{what}");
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
    assert_eq!(did["onlyByUndo"], json!(null));
    assert_eq!(world.labels(), ["Work", "Studio"]);
    let kept = world.here()["accounts"][1]["account"].clone();
    assert_eq!(kept["name"], "Kim Minji");
    assert_eq!(kept["email"], "minji@studio.example");
    assert_eq!(kept["signsIn"], as_computer());

    let back = world.put_back(did["undo"].as_u64().unwrap()).unwrap();
    assert_eq!(back["staysListed"], "Studio");
    assert_eq!(world.own("user.email").unwrap(), "minji@studio.example");
    assert_eq!(world.labels(), ["Work", "Studio"], "Undo leaves it");

    let again = world.did(&listed(&work));
    assert_eq!(again["earlierName"], json!(null), "it was of the list now");
    let back = world.put_back(again["undo"].as_u64().unwrap()).unwrap();
    assert_eq!(
        back["staysListed"],
        json!(null),
        "this choice added nothing"
    );
    world.did(&listed(&work));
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
    assert_eq!(did["onlyByUndo"], "sign-in");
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

#[test]
fn a_name_that_nobody_could_type_as_an_account_is_not_kept_and_the_choice_stands() {
    let (world, work) = named_by_itself("earlier-unfit");
    let email = "minji@studio.example";
    for (name, email) in [
        ("Kim\nMinji", email),
        ("\u{1b}[31mKim", email),
        ("Kim\u{200b} Minji", email),
        ("\u{202e}ijniM miK", email),
        ("Kim Minji", "not an address\nsecond"),
        ("Kim Minji", "minji@stu\u{200d}dio.example"),
        (&"k".repeat(301), email),
    ] {
        world.is_named(name, email);
        world.comes_back_by_undo_alone(&work, &format!("{name:?} {email:?}"));
    }
    world.is_named(&"k".repeat(300), email);
    assert_eq!(world.did(&listed(&work))["earlierName"], "Studio");
}

#[test]
fn a_received_repository_with_a_very_long_name_adds_nothing_to_the_list() {
    let (world, work) = named_by_itself("earlier-endless");
    let config = world.config();
    let with_name = |length: usize| {
        let line = format!("[user]\n\tname = {}\n", "k".repeat(length));
        fs::write(world.repo.config(), config.clone() + &line).unwrap();
    };
    with_name(6_000_000);
    assert_eq!(world.did(&listed(&work))["onlyByUndo"], "name");
    let list = fs::metadata(data_folder().join(LIST)).unwrap().len();
    assert!(list < 4_096, "{list}");

    with_name(17 * 1024 * 1024);
    assert_eq!(world.choose(&work), Err("git-command-failed".into()));
}

#[test]
fn a_name_from_a_repository_says_so_until_the_person_edits_it() {
    let (mut world, work) = named_by_itself("earlier-mark");
    // The second letter of the domain is a Cyrillic one.
    world.is_named("Kim", "kim@w\u{43e}rk.example");
    world.did(&listed(&work));
    world.starts_again();
    let row = |at: usize| world.here()["accounts"][at]["account"].clone();
    assert_eq!(row(0)["fromRepository"], false);
    assert_eq!(row(1)["fromRepository"], true);

    let mut edited = typed("Look-alike", "kim@work.example", &as_computer());
    edited["id"] = row(1)["id"].clone();
    world.save(&edited).unwrap();
    assert_eq!(row(1)["label"], "Look-alike");
    assert_eq!(row(1)["fromRepository"], false);
}

#[test]
fn an_account_removed_from_the_list_does_not_come_back_by_a_choice() {
    let (world, work) = named_by_itself("earlier-removed");
    let home = world.add("Home", "kim@other.example", &as_computer());
    world.did(&listed(&work));
    world
        .act("git_account_remove", &json!({ "id": work }))
        .unwrap();
    assert_eq!(world.labels(), ["Home", "Studio"]);
    world.comes_back_by_undo_alone(&home, "the removed account");
}

#[test]
fn an_email_without_a_name_and_a_name_set_after_a_choice_come_back_by_undo_alone() {
    let (world, work) = named_by_itself("earlier-half");
    for unset in [
        &["config", "--global", "--unset", "user.name"][..],
        &["config", "--unset", "user.name"],
    ] {
        world.repo.git(unset);
    }
    world.comes_back_by_undo_alone(&work, "an email alone");

    let home = world.add("Home", "kim@other.example", &as_computer());
    world.did(&listed(&work));
    world.is_named("Build Bot", "bot@build.example");
    world.comes_back_by_undo_alone(&home, "a name another program set");
}

#[test]
fn an_account_in_use_loses_nothing_by_the_next_choice() {
    let (world, work) = named_by_itself("earlier-in-use");
    let home = world.add("Home", "kim@other.example", &as_computer());
    world.did(&listed(&work));
    let did = world.did(&listed(&home));
    assert_eq!(did["earlierName"], json!(null));
    assert_eq!(did["onlyByUndo"], json!(null));
}

#[test]
fn an_account_with_a_character_that_nobody_sees_is_not_saved() {
    let world = World::new("accounts-invisible");
    let plain = typed("Work", "kim@work.example", &saved("kim", "github.com"));
    for hidden in [
        '\u{200b}', '\u{200c}', '\u{200d}', '\u{2066}', '\u{feff}', '\u{3164}',
    ] {
        for place in ["/label", "/name", "/email", "/signsIn/user"] {
            let mut account = plain.clone();
            let field = account.pointer_mut(place).unwrap();
            let text = field.as_str().unwrap();
            *field = json!(format!("{}{hidden}{}", &text[..1], &text[1..]));
            let refused = Err("git-account-invisible".to_string());
            assert_eq!(world.save(&account), refused, "{place} {hidden:?}");
        }
    }
    world.save(&plain).unwrap();
}

#[test]
fn a_name_that_is_written_with_a_joiner_is_saved() {
    let world = World::new("accounts-joiner");
    let plain = typed("Work", "kim@work.example", &as_computer());
    for name in [
        "\u{639}\u{644}\u{6cc}\u{200c}\u{631}\u{636}\u{627}",
        "\u{dc1}\u{dca}\u{200d}\u{dbb}\u{dd3}",
        "Kim \u{1f469}\u{200d}\u{1f4bb}",
    ] {
        let mut account = plain.clone();
        account["name"] = json!(name);
        account["label"] = json!(name);
        world.save(&account).unwrap();
    }
    for name in [
        "\u{ae40}\u{200d}",
        "\u{200c}\u{ae40}",
        "\u{ae40}\u{200d}\u{200d}\u{ae40}",
    ] {
        let mut account = plain.clone();
        account["name"] = json!(name);
        let refused = Err("git-account-invisible".to_string());
        assert_eq!(world.save(&account), refused, "{name:?}");
    }
}
