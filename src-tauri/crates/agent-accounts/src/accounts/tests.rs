#![expect(
    clippy::disallowed_methods,
    reason = "the tests plant a home and read back what is there"
)]

use std::collections::BTreeMap;
use std::fs;

use tempfile::TempDir;

use super::*;
use crate::Limit;

/// A person's home with folders of accounts in it, and the list in the app's data beside it.
struct Desk {
    folder: TempDir,
    accounts: Accounts,
}

impl Desk {
    fn new() -> Self {
        let desk = Self {
            folder: tempfile::tempdir().unwrap(),
            accounts: Accounts::default(),
        };
        desk.accounts.keep_in(&desk.at("data"));
        desk
    }

    fn at(&self, name: &str) -> PathBuf {
        self.folder.path().join(name)
    }

    fn account_folder(&self, name: &str) -> PathBuf {
        let folder = self.at(name);
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join(".claude.json"), "{}").unwrap();
        folder
    }

    /// Adds the account signed in as `address` in the folder `name`.
    fn add(&self, name: &str, address: &str) -> Uuid {
        let found = self.accounts.found_one(&self.account_folder(name)).unwrap();
        self.accounts
            .add(found.id, &signed_in(address), None)
            .unwrap();
        found.id
    }

    /// Another run of Atlas over the same data.
    fn restart(&mut self) {
        self.accounts = Accounts::default();
        self.accounts.keep_in(&self.at("data"));
    }

    fn chosen(&self, project: &Path) -> Chosen {
        self.accounts.list(Some(project)).unwrap().chosen.unwrap()
    }

    fn everything_in(&self, name: &str) -> BTreeMap<PathBuf, Vec<u8>> {
        let files = fs::read_dir(self.at(name)).unwrap();
        files
            .map(|file| file.unwrap().path())
            .map(|file| (file.clone(), fs::read(file).unwrap()))
            .collect()
    }
}

fn signed_in(address: &str) -> SignedIn {
    SignedIn::As(Some(address.into()))
}

fn own(id: Uuid, is_own: bool) -> Chosen {
    let id = AccountId::Own(id);
    Chosen::Account { id, is_own }
}

#[test]
fn only_folders_claude_code_ran_in_are_found_and_a_listed_one_is_not_found_again() {
    let desk = Desk::new();
    let work = desk.account_folder(".claude-work");
    fs::create_dir(desk.at(".claude-notes")).unwrap();
    fs::write(desk.at(".claude-file"), "").unwrap();
    let elsewhere = desk.account_folder("elsewhere");
    let accounts = &desk.accounts;
    accounts.look_in(desk.folder.path().into(), |home| {
        vec![home.join("elsewhere"), home.join("no-such")]
    });
    let found = accounts.find().unwrap();
    let folders: Vec<&Path> = found.iter().map(|one| Path::new(&one.folder)).collect();
    assert_eq!(folders, [&*work, &*elsewhere]);
    let of_another_app: Vec<bool> = found.iter().map(|one| one.is_another_apps).collect();
    assert_eq!(of_another_app, [false, true]);
    let picked = accounts.found_one(&desk.account_folder("work-claude"));
    assert!(!picked.unwrap().is_another_apps, "told by its name");
    assert_eq!(accounts.found_one(&elsewhere).as_ref(), Some(&found[1]));
    assert_eq!(accounts.find().unwrap(), found, "an id changed");

    let id = found[0].id;
    let nobody = accounts.add(id, &SignedIn::Nobody, None);
    assert_eq!(nobody, Err(Refusal::NotSignedIn));
    assert_eq!(
        accounts.add(id, &SignedIn::Unknown, None),
        Err(Refusal::NotKnown)
    );
    accounts
        .add(id, &signed_in("sam@work.example"), None)
        .unwrap();
    assert_eq!(accounts.find().unwrap(), found[1..]);

    let row = &accounts.list(None).unwrap().accounts[1];
    assert_eq!(row.name.as_deref(), Some("sam@work.example"));
    assert_eq!(row.folder.as_deref(), work.to_str());
}

#[test]
fn an_account_on_the_list_is_not_added_twice_by_folder_or_address() {
    let desk = Desk::new();
    let accounts = &desk.accounts;
    accounts
        .told(AccountId::Terminal, &signed_in("sam@home.example"))
        .unwrap();
    let work = desk.add("work", "sam@work.example");
    let copy = accounts.found_one(&desk.account_folder("copy")).unwrap();
    let again = |address| accounts.add(copy.id, &signed_in(address), None);
    let listed = |account| Err(Refusal::Listed { account });
    assert_eq!(again("sam@work.example"), listed(AccountId::Own(work)));
    assert_eq!(again("sam@home.example"), listed(AccountId::Terminal));
    let slash = PathBuf::from(format!("{}/", desk.at("work").display()));
    let same = accounts.found_one(&slash).unwrap();
    assert_eq!(
        accounts.add(same.id, &signed_in("other@work.example"), None),
        listed(AccountId::Own(work))
    );
}

#[test]
fn a_project_keeps_its_own_account_and_never_gets_another_in_silence() {
    let mut desk = Desk::new();
    let project = desk.at("shop");
    fs::create_dir(&project).unwrap();
    let (home, work) = (desk.add("home", "a@x"), desk.add("work", "b@x"));
    let terminal = Chosen::Account {
        id: AccountId::Terminal,
        is_own: false,
    };
    assert_eq!(desk.chosen(&project), terminal);

    desk.accounts
        .open_new_tasks_on(AccountId::Own(home))
        .unwrap();
    assert_eq!(desk.chosen(&project), own(home, false));
    desk.accounts
        .use_in_project(AccountId::Own(work), &project)
        .unwrap();
    desk.restart();
    assert_eq!(desk.chosen(&project), own(work, true));
    assert_eq!(desk.chosen(&desk.at("other")), own(home, false));
    let rows = desk.accounts.list(None).unwrap().accounts;
    assert_eq!(
        rows[2].used_in,
        [confined_files::real_path(&project).unwrap()]
    );

    desk.accounts.take_off(work).unwrap();
    assert_eq!(desk.chosen(&project), Chosen::NotListed);
    desk.accounts.put_back(work).unwrap();
    assert_eq!(desk.chosen(&project), own(work, true));

    desk.accounts.take_off(home).unwrap();
    assert_eq!(desk.chosen(&desk.at("other")), terminal);
    desk.accounts.put_back(home).unwrap();
    assert_eq!(desk.chosen(&desk.at("other")), own(home, false));

    desk.accounts.take_off(work).unwrap();
    desk.accounts
        .use_in_project(AccountId::Terminal, &project)
        .unwrap();
    let id = AccountId::Terminal;
    assert_eq!(desk.chosen(&project), Chosen::Account { id, is_own: true });
}

#[test]
fn a_folder_is_added_with_the_address_that_showed_beside_it_or_not_at_all() {
    let desk = Desk::new();
    let found = desk
        .accounts
        .found_one(&desk.account_folder("work"))
        .unwrap();
    let add = |now| desk.accounts.add(found.id, &now, Some("sam@x"));
    for now in [Some("kim@x".to_owned()), None] {
        let changed = Refusal::SignInChanged { now: now.clone() };
        assert_eq!(add(SignedIn::As(now)), Err(changed));
    }
    assert_eq!(desk.accounts.list(None).unwrap().accounts.len(), 1);
    add(signed_in("sam@x")).unwrap();
}

#[test]
fn another_address_waits_until_the_person_accepts_it() {
    let desk = Desk::new();
    let accounts = &desk.accounts;
    let work = AccountId::Own(desk.add("work", "old@x"));
    for id in [AccountId::Terminal, work] {
        accounts.told(id, &signed_in("old@x")).unwrap();
        assert_eq!(accounts.told(id, &signed_in("old@x")), Ok(None));
        let before = Some("old@x".to_owned());
        assert_eq!(accounts.told(id, &signed_in("new@x")), Ok(before.clone()));
        assert_eq!(accounts.told(id, &signed_in("new@x")), Ok(before));
        assert_eq!(accounts.told(id, &SignedIn::Nobody), Ok(None));
        // The page still shows the one before, and the person did not say yes to the new one.
        let changed = Refusal::SignInChanged {
            now: Some("new@x".into()),
        };
        assert_eq!(accounts.accept(id, "seen@x"), Err(changed));
        accounts.accept(id, "new@x").unwrap();
        assert_eq!(accounts.told(id, &signed_in("new@x")), Ok(None));
    }
}

#[test]
fn a_moved_folder_is_gone_until_it_is_picked_again_with_the_same_account_or_nobody() {
    let desk = Desk::new();
    let accounts = &desk.accounts;
    let id = desk.add("work", "sam@x");
    let work = AccountId::Own(id);
    assert!(accounts.to_open(&work.into()).unwrap().is_some());
    fs::rename(desk.at("work"), desk.at("moved")).unwrap();
    // A tool that ran at the old path since made a folder there.
    fs::create_dir(desk.at("work")).unwrap();
    assert_eq!(accounts.to_open(&work.into()), Err(Refusal::FolderGone));
    assert_eq!(accounts.folder_to_ask_in(work), Err(Refusal::FolderGone));
    assert!(!accounts.list(None).unwrap().accounts[1].folder_is_there);

    let moved = desk.at("moved").display().to_string();
    let now = Some("other@x".to_owned());
    assert_eq!(
        accounts.repick(id, &moved, &SignedIn::As(now.clone())),
        Err(Refusal::OtherAccount {
            listed: Some("sam@x".into()),
            now
        })
    );
    assert_eq!(
        accounts.repick(id, &moved, &SignedIn::Unknown),
        Err(Refusal::NotKnown)
    );
    accounts.repick(id, &moved, &SignedIn::Nobody).unwrap();
    let account = accounts.to_open(&work.into()).unwrap().unwrap();
    assert_eq!(account.folder, moved);
    // Whoever signs in there next is held against the account's own address.
    let before = Some("sam@x".to_owned());
    assert_eq!(accounts.told(work, &signed_in("other@x")), Ok(before));
}

#[test]
fn an_account_added_in_this_run_is_asked_about_in_the_folder_it_was_moved_to() {
    let desk = Desk::new();
    let id = desk.add("work", "sam@x");
    let moved = desk.at("moved");
    fs::rename(desk.at("work"), &moved).unwrap();
    let ask = || desk.accounts.folder_to_ask_in(AccountId::Own(id));
    assert_eq!(ask(), Err(Refusal::FolderGone));
    let moved = moved.to_str().unwrap().to_owned();
    desk.accounts
        .repick(id, &moved, &signed_in("sam@x"))
        .unwrap();
    assert_eq!(ask(), Ok(Some(moved)));
}

#[test]
fn an_account_s_folder_is_the_same_after_all_that_is_done_with_it() {
    let desk = Desk::new();
    let accounts = &desk.accounts;
    let folder = desk.account_folder("work");
    fs::write(folder.join("settings.json"), "{\"a\": 1}").unwrap();
    let before = desk.everything_in("work");
    let id = desk.add("work", "sam@x");
    let work = AccountId::Own(id);
    let project = desk.at("work");
    accounts.told(work, &signed_in("new@x")).unwrap();
    accounts.accept(work, "new@x").unwrap();
    accounts.rename(AccountId::Own(id), "Work").unwrap();
    accounts.open_new_tasks_on(work).unwrap();
    accounts.use_in_project(work, &project).unwrap();
    accounts.to_open(&work.into()).unwrap();
    accounts.take_off(id).unwrap();
    accounts.put_back(id).unwrap();
    accounts.take_off(id).unwrap();
    assert_eq!(desk.everything_in("work"), before);
}

#[cfg(unix)]
#[test]
fn the_list_is_for_the_person_alone_and_holds_what_was_allowed_and_no_more() {
    use std::os::unix::fs::PermissionsExt;
    let desk = Desk::new();
    let id = desk.add("work", "sam@x");
    let file = desk.at("data/accounts.json");
    let mode = fs::metadata(&file).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
    let kept: serde_json::Value = serde_json::from_slice(&fs::read(file).unwrap()).unwrap();
    let folder = desk.at("work");
    let told = serde_json::json!({
        "format": 1,
        "accounts": [{ "id": id, "name": "sam@x", "folder": folder, "address": "sam@x" }],
        "newTasks": "computer",
        "projects": [],
    });
    assert_eq!(kept, told);
}

#[test]
fn the_terminal_s_account_keeps_the_name_it_was_given_until_that_is_emptied() {
    let mut desk = Desk::new();
    let terminal = AccountId::Terminal;
    let file = desk.at("data/accounts.json");
    let kept = || serde_json::from_slice::<serde_json::Value>(&fs::read(&file).unwrap()).unwrap();
    let name = |desk: &Desk| desk.accounts.list(None).unwrap().accounts[0].name.clone();
    desk.add("work", "sam@x");
    let before_any_name = kept();
    assert_eq!(before_any_name.get("terminalName"), None);
    desk.restart();
    assert_eq!(name(&desk), None, "a list from before names were kept");

    desk.accounts.rename(terminal, "  My\n home ").unwrap();
    desk.restart();
    assert_eq!(name(&desk).as_deref(), Some("My home"));
    desk.accounts
        .told(terminal, &signed_in("sam@home"))
        .unwrap();
    assert_eq!(name(&desk).as_deref(), Some("My home"));

    desk.accounts.rename(terminal, &"a".repeat(200)).unwrap();
    assert_eq!(name(&desk).unwrap().len(), 80);

    desk.accounts.rename(terminal, " ").unwrap();
    desk.restart();
    assert_eq!(name(&desk), None);
    assert_eq!(kept().get("terminalName"), None);
}

#[test]
fn the_terminal_s_account_is_named_before_any_other_is_added_and_an_added_one_never_loses_its_name()
{
    let desk = Desk::new();
    let accounts = &desk.accounts;
    accounts.rename(AccountId::Terminal, "Home").unwrap();
    let id = AccountId::Own(desk.add("work", "sam@x"));
    assert_eq!(accounts.rename(id, " "), Err(Refusal::NameEmpty));
    let listed = accounts.list(None).unwrap().accounts;
    let names: Vec<_> = listed.iter().map(|row| row.name.as_deref()).collect();
    assert_eq!(names, [Some("Home"), Some("sam@x")]);
}

#[test]
fn a_newer_list_is_kept_as_it_is() {
    let mut desk = Desk::new();
    let id = desk.add("work", "sam@x");
    let file = desk.at("data/accounts.json");
    let whole = fs::read_to_string(&file).unwrap();
    let newer = whole.replace("\"format\":1", "\"format\":2");
    fs::write(&file, &newer).unwrap();
    desk.restart();
    let why = Unreadable::WrittenByNewerAtlas;
    let lost = Refusal::ListLost { why };
    assert_eq!(desk.accounts.list(None), Err(lost.clone()));
    assert_eq!(
        desk.accounts.to_open(&AccountId::Own(id).into()),
        Err(lost.clone())
    );
    assert_eq!(desk.accounts.rename(AccountId::Own(id), "x"), Err(lost));
    assert_eq!(fs::read_to_string(&file).unwrap(), newer);
}

#[test]
fn a_damaged_list_is_never_an_empty_one_until_an_account_is_added() {
    let desk = Desk::new();
    desk.add("work", "sam@x");
    fs::write(desk.at("data/accounts.json"), "{").unwrap();
    let why = Unreadable::Damaged;
    let lost = Refusal::ListLost { why };
    assert_eq!(desk.accounts.list(None), Err(lost.clone()));
    let nothing = desk.accounts.open_new_tasks_on(AccountId::Terminal);
    assert_eq!(nothing, Err(lost));
    desk.add("work", "sam@x");
    assert_eq!(desk.accounts.list(None).unwrap().accounts.len(), 2);
}

const HOUR: i64 = 60 * 60 * 1000;

/// When a terminal was opened that no change of a sign-in comes after.
const AFTER: i64 = i64::MAX;

fn now() -> i64 {
    epoch_milliseconds(SystemTime::now())
}

fn figures(percent: f64, read_at: i64) -> Figures {
    let limit = |hours| {
        Some(Limit {
            percent,
            resets_at: now() + hours * HOUR,
        })
    };
    Figures {
        five_hour: limit(1),
        weekly: limit(90),
        read_at,
    }
}

impl Desk {
    fn row(&self, id: AccountId) -> AccountRow {
        let rows = self.accounts.list(None).unwrap().accounts;
        rows.into_iter().find(|row| row.id == id).unwrap()
    }

    fn usage(&self, id: AccountId) -> Usage {
        self.row(id).usage
    }
}

#[test]
fn each_account_keeps_its_last_figures_until_their_window_starts_anew() {
    let mut desk = Desk::new();
    let work = AccountId::Own(desk.add("work", "sam@work"));
    assert_eq!(desk.usage(work), Usage::AfterAnswer);
    let (old, new) = (figures(12.0, now() - HOUR), figures(43.5, now()));
    desk.accounts.told_usage(work, AFTER, Some(new));
    desk.accounts.told_usage(work, AFTER, Some(old));
    desk.accounts.told_usage(work, AFTER, None);
    desk.accounts.told_usage(AccountId::Terminal, AFTER, None);
    desk.restart();
    assert_eq!(desk.usage(work), Usage::Figures(new));
    assert_eq!(
        desk.usage(AccountId::Terminal),
        Usage::AfterAnswer,
        "of this run only"
    );

    let mut passed = figures(44.0, now() + 1);
    passed.five_hour.as_mut().unwrap().resets_at = now() - 1;
    desk.accounts.told_usage(work, AFTER, Some(passed));
    let left = Figures {
        five_hour: None,
        ..passed
    };
    assert_eq!(desk.usage(work), Usage::Figures(left));
    passed.weekly.as_mut().unwrap().resets_at = now() - 1;
    passed.read_at += 1;
    desk.accounts.told_usage(work, AFTER, Some(passed));
    assert_eq!(desk.usage(work), Usage::AfterAnswer);
    assert_eq!(desk.row(work).last_told, Some(passed));
    desk.accounts.told_usage(work, AFTER, None);
    assert_eq!(desk.usage(work), Usage::NotGiven);
    let file = fs::read_to_string(desk.at("data/usage.json")).unwrap();
    assert!(!file.contains("sam@") && !file.contains("/work"), "{file}");
}

#[test]
fn the_figures_of_another_sign_in_are_forgotten() {
    let mut desk = Desk::new();
    let id = desk.add("work", "sam@work");
    let work = AccountId::Own(id);
    let told = Usage::Figures(figures(43.0, now()));
    let tell = |desk: &Desk| {
        let Usage::Figures(figures) = told else {
            unreachable!()
        };
        desk.accounts.told_usage(work, AFTER, Some(figures));
    };
    tell(&desk);
    desk.accounts.told(work, &signed_in("sam@work")).unwrap();
    assert_eq!(desk.usage(work), told);
    desk.restart();
    desk.accounts.told(work, &signed_in("kim@work")).unwrap();
    assert_eq!(desk.usage(work), Usage::AfterAnswer);
    // Those of the new sign-in stay, whether or not the person accepted it.
    tell(&desk);
    desk.accounts.told(work, &signed_in("kim@work")).unwrap();
    assert_eq!(desk.usage(work), told);
    desk.accounts.take_off(id).unwrap();
    desk.accounts.put_back(id).unwrap();
    assert_eq!(desk.usage(work), Usage::AfterAnswer);
}

#[test]
fn figures_from_before_an_address_was_known_are_of_nobody() {
    let desk = Desk::new();
    let own = AccountId::Terminal;
    let before = now();
    let told = figures(43.0, before);
    desk.accounts.told_usage(own, before, Some(told));
    assert_eq!(desk.usage(own), Usage::Figures(told));
    // Somebody signed in anew in a terminal before Atlas asked for the first time.
    desk.accounts.told(own, &signed_in("kim@home")).unwrap();
    assert_eq!(desk.usage(own), Usage::AfterAnswer);
    desk.accounts.told_usage(own, before, Some(told));
    assert_eq!(desk.usage(own), Usage::AfterAnswer);
    let new = figures(7.0, now());
    desk.accounts.told_usage(own, AFTER, Some(new));
    desk.accounts.told(own, &signed_in("kim@home")).unwrap();
    assert_eq!(desk.usage(own), Usage::Figures(new));
}

#[test]
fn figures_wait_for_another_atlas_and_a_new_sign_in_never_shows_the_ones_before() {
    let mut desk = Desk::new();
    let work = AccountId::Own(desk.add("work", "sam@work"));
    let lock = desk.at("data").join("accounts.lock");
    let another_atlas = || lock_in_turn(&lock, Duration::ZERO).unwrap();
    let old = figures(43.0, now());
    let held = another_atlas();
    let began = std::time::Instant::now();
    for opened_at in 0..20 {
        desk.accounts.told_usage(work, AFTER - opened_at, Some(old));
    }
    let took = began.elapsed();
    assert!(took < Duration::from_secs(1), "a quit waited {took:?}");
    drop(held);
    assert_eq!(desk.usage(work), Usage::Figures(old));

    let held = another_atlas();
    for _ in 0..2 {
        let told = desk.accounts.told(work, &signed_in("kim@work"));
        assert_eq!(told, Ok(Some("sam@work".into())));
        assert_eq!(desk.usage(work), Usage::AfterAnswer);
        desk.accounts.told_usage(work, 1, Some(old));
        assert_eq!(desk.usage(work), Usage::AfterAnswer);
    }
    // Closed before the files were free, so the next Atlas asks and tries again.
    desk.restart();
    drop(held);
    desk.accounts.told(work, &signed_in("kim@work")).unwrap();
    assert_eq!(desk.usage(work), Usage::AfterAnswer);
    desk.restart();
    assert_eq!(desk.usage(work), Usage::AfterAnswer);
}

#[test]
fn an_account_nobody_named_is_called_by_the_address_it_has_now() {
    let desk = Desk::new();
    let (unnamed, named) = (desk.add("one", "sam@x"), desk.add("two", "ann@x"));
    desk.accounts.rename(AccountId::Own(named), "Work").unwrap();
    for (id, now) in [(unnamed, "kim@x"), (named, "eve@x")] {
        let id = AccountId::Own(id);
        desk.accounts.told(id, &signed_in(now)).unwrap();
        desk.accounts.accept(id, now).unwrap();
    }
    let rows = desk.accounts.list(None).unwrap().accounts.into_iter();
    let called: Vec<_> = rows.skip(1).map(|row| row.name).collect();
    assert_eq!(called, [Some("kim@x".into()), Some("Work".into())]);
}

#[test]
fn a_new_address_is_never_kept_beside_the_figures_of_the_one_before() {
    let mut desk = Desk::new();
    let work = AccountId::Own(desk.add("work", "sam@work"));
    desk.accounts
        .told_usage(work, AFTER, Some(figures(43.0, now())));
    let lock = desk.at("data").join("accounts.lock");
    let held = lock_in_turn(&lock, Duration::ZERO).unwrap();
    desk.accounts.told(work, &signed_in("kim@work")).unwrap();
    drop(held);
    // The figures still stand on the disk as the person takes the new address, and Atlas is closed.
    let accepted = desk.accounts.accept(work, "kim@work");
    desk.restart();
    let row = desk.accounts.list(None).unwrap().accounts.remove(1);
    assert_eq!(accepted, Err(Refusal::NotKnown));
    assert_eq!(row.address.as_deref(), Some("sam@work"));
    desk.accounts.told(work, &signed_in("kim@work")).unwrap();
    desk.accounts.accept(work, "kim@work").unwrap();
    desk.restart();
    assert_eq!(desk.usage(work), Usage::AfterAnswer);
}

#[test]
fn a_terminal_from_before_another_sign_in_tells_no_figure_of_it() {
    let mut desk = Desk::new();
    let work = AccountId::Own(desk.add("work", "sam@work"));
    let before = now();
    desk.accounts
        .told_usage(work, before, Some(figures(43.0, before)));
    desk.accounts.told(work, &signed_in("kim@work")).unwrap();
    // It answers on, perhaps still as the one before, and Atlas is started again meanwhile.
    for _ in 0..2 {
        let later = figures(44.0, now() + HOUR);
        desk.accounts.told_usage(work, before, Some(later));
        assert_eq!(desk.usage(work), Usage::AfterAnswer);
        desk.accounts.told_usage(work, before, None);
        assert_eq!(desk.usage(work), Usage::AfterAnswer);
        desk.restart();
    }
    let new = figures(7.0, now());
    desk.accounts.told_usage(work, AFTER, Some(new));
    desk.accounts
        .told_usage(work, before, Some(figures(44.0, now() + HOUR)));
    assert_eq!(desk.usage(work), Usage::Figures(new));
}

#[test]
fn no_address_and_no_figure_is_shown_where_the_person_s_shell_decides_the_account() {
    let desk = Desk::new();
    let accounts = &desk.accounts;
    let id = desk.add("work", "sam@work");
    for account in [AccountId::Terminal, AccountId::Own(id)] {
        accounts.told(account, &signed_in("sam@work")).unwrap();
        accounts.told_usage(account, now(), Some(figures(43.0, now())));
        let row = || {
            let rows = accounts.list(None).unwrap().accounts;
            rows.into_iter().find(|row| row.id == account).unwrap()
        };
        let shell = &SignedIn::AsTheShellDecides;
        for _ in 0..2 {
            assert_eq!(accounts.told(account, shell), Ok(None));
            accounts.told(account, &SignedIn::Unknown).unwrap();
            let row = row();
            assert_eq!((row.address, row.shell_decides), (None, true));
            assert_eq!(row.usage, Usage::AfterAnswer);
        }
        accounts.told(account, &signed_in("sam@work")).unwrap();
        assert_eq!(row().address.as_deref(), Some("sam@work"));
    }
    let shell = &SignedIn::AsTheShellDecides;
    let found = accounts.found_one(&desk.account_folder("new")).unwrap();
    assert_eq!(
        accounts.add(found.id, shell, None),
        Err(Refusal::ShellDecides)
    );
    let moved = desk.at("new").display().to_string();
    assert_eq!(
        accounts.repick(id, &moved, shell),
        Err(Refusal::ShellDecides)
    );
}

#[test]
fn of_two_changes_at_once_both_are_kept() {
    for is_one_atlas in [true, false] {
        let desk = Desk::new();
        let id = desk.add("work", "a@x");
        let other = if is_one_atlas {
            desk.accounts.clone()
        } else {
            let other = Accounts::default();
            other.keep_in(&desk.at("data"));
            other
        };
        let project = desk.at("shop");
        fs::create_dir(&project).unwrap();
        let gate = std::sync::Barrier::new(2);
        for round in 0..200 {
            let account = [AccountId::Terminal, AccountId::Own(id)][round % 2];
            let name = format!("Work {round}");
            std::thread::scope(|scope| {
                scope.spawn(|| {
                    gate.wait();
                    desk.accounts.use_in_project(account, &project).unwrap();
                });
                scope.spawn(|| {
                    gate.wait();
                    other.rename(AccountId::Own(id), &name).unwrap();
                });
            });
            let listed = desk.accounts.list(Some(&project)).unwrap();
            let is_own = true;
            let chosen = Some(Chosen::Account {
                id: account,
                is_own,
            });
            let kept = (listed.accounts[1].name.as_deref(), listed.chosen);
            assert_eq!(kept, (Some(&*name), chosen), "{round} {is_one_atlas}");
        }
    }
}

#[test]
fn what_a_later_atlas_wrote_of_an_account_or_a_project_is_written_back() {
    let desk = Desk::new();
    let id = desk.add("work", "a@x");
    let project = desk.at("shop");
    fs::create_dir(&project).unwrap();
    let accounts = &desk.accounts;
    accounts
        .use_in_project(AccountId::Own(id), &project)
        .unwrap();
    let file = desk.at("data/accounts.json");
    let read = || serde_json::from_slice::<serde_json::Value>(&fs::read(&file).unwrap()).unwrap();
    let mut later = read();
    later["accounts"][0]["colour"] = "red".into();
    later["projects"][0]["until"] = 7.into();
    fs::write(&file, later.to_string()).unwrap();
    accounts.rename(AccountId::Own(id), "Work").unwrap();
    accounts.take_off(id).unwrap();
    accounts.put_back(id).unwrap();
    accounts
        .use_in_project(AccountId::Terminal, &project)
        .unwrap();
    later["accounts"][0]["name"] = "Work".into();
    later["projects"][0]["account"] = "computer".into();
    assert_eq!(read(), later);
}

#[test]
fn a_newer_usage_file_is_kept_as_it_is() {
    let desk = Desk::new();
    let file = desk.at("data/usage.json");
    let newer = r#"{"format":2,"accounts":{}}"#;
    fs::create_dir_all(desk.at("data")).unwrap();
    fs::write(&file, newer).unwrap();
    let told = figures(43.0, now());
    desk.accounts
        .told_usage(AccountId::Terminal, AFTER, Some(told));
    assert_eq!(desk.usage(AccountId::Terminal), Usage::AfterAnswer);
    assert_eq!(fs::read_to_string(&file).unwrap(), newer);
    fs::write(&file, "{").unwrap();
    desk.accounts
        .told_usage(AccountId::Terminal, AFTER, Some(told));
    assert_eq!(desk.usage(AccountId::Terminal), Usage::Figures(told));
}

#[test]
fn an_account_is_signed_out_until_it_answers_or_says_who_is_there() {
    let desk = Desk::new();
    let accounts = &desk.accounts;
    let id = AccountId::Terminal;
    assert!(!accounts.is_signed_out(id));
    accounts.told(id, &SignedIn::Nobody).unwrap();
    accounts.told(id, &SignedIn::Unknown).unwrap();
    // A terminal that still runs tells again what it heard before.
    accounts.told_usage(id, now(), Some(figures(20.0, now() - HOUR)));
    assert!(accounts.is_signed_out(id));
    accounts.told_usage(id, now(), Some(figures(20.0, now() + 1)));
    assert!(!accounts.is_signed_out(id));

    accounts.told(id, &SignedIn::Nobody).unwrap();
    accounts.told(id, &signed_in("old@x")).unwrap();
    assert!(!accounts.is_signed_out(id));
}

#[test]
fn a_session_goes_on_in_its_own_home_whether_or_not_that_is_listed() {
    let desk = Desk::new();
    let listed = desk.add("listed", "sam@x");
    let of = |name: &str| desk.accounts.of_a_session(&desk.at(name)).unwrap();
    assert_eq!(of("listed"), Some(AccountId::Own(listed).into()));

    let home = desk.account_folder("profile");
    let on = of("profile").unwrap();
    assert_eq!(of("profile").as_ref(), Some(&on), "it keeps its id");
    assert_eq!(on.clone().held_to(None), None, "nobody is named");
    let on = on.held_to(Some("kim@x".into())).unwrap();
    let account = desk.accounts.to_open(&on).unwrap().unwrap();
    assert_eq!(Path::new(&account.folder), home);
    assert_eq!(account.address.as_deref(), Some("kim@x"));
    let own = AccountId::Own(account.id);
    desk.accounts
        .told_usage(own, AFTER, Some(figures(43.0, now())));
    let kept = fs::read_to_string(desk.at("data/usage.json")).unwrap_or_default();
    assert!(!kept.contains(&account.id.to_string()), "{kept}");
    let found = desk.accounts.found_one(&home).unwrap();
    assert_ne!(found.id, account.id, "listed later, it is another account");
    let accounts = desk.accounts.list(None).unwrap().accounts;
    assert_eq!(accounts.len(), 2, "nothing is put on the list");

    fs::remove_file(home.join(".claude.json")).unwrap();
    assert_eq!(desk.accounts.to_open(&on), Err(Refusal::FolderGone));
    assert_eq!(of("profile"), None);

    // Nobody knows whether a lost list held it to someone.
    desk.account_folder("profile");
    fs::write(desk.at("data/accounts.json"), "{").unwrap();
    let lost = desk.accounts.of_a_session(&home);
    assert!(matches!(lost, Err(Refusal::ListLost { .. })), "{lost:?}");
}
