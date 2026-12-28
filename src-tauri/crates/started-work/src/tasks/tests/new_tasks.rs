//! What a person kept for the new tasks of a project, obeyed as one starts.

use serde_json::json;

use super::*;
use crate::answers::{BaseGone, PickedPlace, UnopenedAgent};

fn text<const MOST: usize>(text: &str) -> atlas_contract::Text<MOST> {
    serde_json::from_value(json!(text)).unwrap()
}

fn prefix(to: &str) -> NewTaskSetting {
    let to = Some(text(to));
    NewTaskSetting::Prefix { to }
}

fn branch(reference: &str) -> ChosenStart {
    let reference = text(reference);
    ChosenStart::Branch { reference }
}

fn starts_at(reference: &str) -> NewTaskSetting {
    let to = branch(reference);
    NewTaskSetting::StartingPoint { to }
}

fn picked(place: &PickedPlace) -> ChosenPlace {
    let id = text(&place.id.to_string());
    ChosenPlace::Picked { id }
}

impl Desk {
    fn keep_for(
        &self,
        name: &str,
        setting: &NewTaskSetting,
    ) -> Result<SettingUndo, SettingNotKept> {
        let (change, _) = self.work.setting_change(&self.at(name), setting)?;
        self.work.keep_setting(&change)
    }

    #[track_caller]
    fn pick(&self, name: &str, folder: &str) -> PickedPlace {
        let picked = self.work.pick_place(&self.at(name), &self.at(folder));
        picked.unwrap_or_else(|why| panic!("{why:?}"))
    }

    #[track_caller]
    fn keep_place(&self, name: &str, folder: &str) {
        fs::create_dir_all(self.at(folder)).unwrap();
        let to = picked(&self.pick(name, folder));
        self.keep_for(name, &NewTaskSetting::Place { to }).unwrap();
    }

    fn settings_of(&self, name: &str) -> NewTaskChoices {
        self.work.new_task_settings(&self.at(name)).unwrap()
    }

    fn settings_file(&self) -> PathBuf {
        self.at("home/settings/project-settings.json")
    }

    fn preview_of(&self, own: &ForThisTask) -> Preview {
        let shop = self.at("shop");
        self.work
            .preview(&shop, "fix login", None, own, ReportAsked::No)
    }
}

fn unusable(folder: PathBuf, inside: Option<PathBuf>) -> Refusal {
    Refusal::PlaceUnusable { folder, inside }
}

#[test]
fn only_the_project_it_was_told_of_starts_another_way_and_does_after_a_restart() {
    let mut desk = Desk::new();
    desk.repository("other");
    for name in ["shop", "other"] {
        let folder = desk.at(name);
        git(&folder, &["checkout", "-q", "-b", "develop"]);
        git(&folder, &["commit", "-q", "--allow-empty", "-m", "two"]);
        git(&folder, &["checkout", "-q", "main"]);
    }
    desk.keep_for("shop", &prefix("fix/")).unwrap();
    desk.keep_for("shop", &starts_at("refs/heads/develop"))
        .unwrap();
    desk.keep_place("shop", "trees");
    desk.restart();

    let task = desk.started("login page");
    assert_eq!(task.branch, "fix/login-page");
    assert_eq!(task.folder, desk.at("trees/fix-login-page"));
    let develop = git(&desk.at("shop"), &["rev-parse", "develop"]);
    assert_eq!(git(&task.folder, &["rev-parse", "HEAD"]), develop);
    assert_eq!((task.commit, task.base_gone), (Some(develop), None));
    assert!(!desk.at("shop-worktrees").exists());

    let task = desk.start_in(&desk.at("other"), "login page");
    assert_eq!(task.branch, "login-page");
    assert_eq!(task.folder, desk.at("other-worktrees/login-page"));
    let main = git(&desk.at("other"), &["rev-parse", "main"]);
    assert_eq!(task.commit, Some(main));
}

#[test]
fn a_prefix_stands_before_a_name_atlas_makes_and_never_before_a_typed_one() {
    let desk = Desk::new();
    desk.keep_for("shop", &prefix(" fix/ ")).unwrap();
    assert_eq!(desk.settings_of("shop").prefix.as_deref(), Some("fix/"));
    for name in ["fix/login", "fix/login-2"] {
        assert_eq!(desk.started("login").branch, name);
    }
    let StartAnswer::Started { task } = desk.start_as("mine") else {
        panic!("a typed name is free")
    };
    assert_eq!(task.branch, "mine");
    // As shown is typed too.
    let taken = desk.start_as("fix/login");
    let free = "fix/login-3".to_string();
    let why = Refusal::NameTaken { free };
    assert_eq!(taken, StartAnswer::Refused { why });

    // Below a branch no other can be made.
    desk.keep_for("shop", &prefix("mine/")).unwrap();
    assert_eq!(desk.started("search").branch, "mine-search");

    for refused in ["a b?", "-", "x..", "/", &"가".repeat(14)] {
        let told = desk.keep_for("shop", &prefix(refused));
        assert_eq!(told, Err(SettingNotKept::PrefixRefused), "{refused}");
    }
    desk.keep_for("shop", &prefix("  ")).unwrap();
    assert_eq!(desk.settings_of("shop").prefix, None);
}

#[test]
fn a_starting_point_that_is_gone_gives_way_and_says_which() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    git(&shop, &["branch", "develop"]);
    git(&shop, &["update-ref", "refs/remotes/origin/next", "HEAD"]);
    git(
        &shop,
        &[
            "symbolic-ref",
            "refs/remotes/origin/HEAD",
            "refs/remotes/origin/next",
        ],
    );
    git(&shop, &["tag", "v1"]);
    let settings = desk.settings_of("shop").starting_point;
    let mut names: Vec<_> = settings.branches.iter().map(|one| &*one.name).collect();
    names.sort_unstable();
    assert_eq!(names, ["develop", "main", "origin/next"]);
    assert_eq!(settings.automatic.as_deref(), Some("main"));

    for refused in [
        "develop",
        "refs/tags/v1",
        "HEAD",
        "refs/heads/main~0",
        "refs/heads/nowhere",
    ] {
        let told = desk.keep_for("shop", &starts_at(refused));
        assert_eq!(told, Err(SettingNotKept::BranchGone), "{refused}");
    }
    desk.keep_for("shop", &starts_at("refs/heads/develop"))
        .unwrap();
    git(&shop, &["branch", "-D", "develop"]);
    let kept = desk.settings_of("shop").starting_point.kept.unwrap();
    assert_eq!((&*kept.branch.name, kept.is_there), ("develop", false));
    let gone = BaseGone {
        branch: "develop".into(),
        base: "main".into(),
    };
    let Preview::Would {
        from, base_gone, ..
    } = desk.preview_of(&ForThisTask::default())
    else {
        panic!("it starts all the same")
    };
    assert_eq!((&*from.name, base_gone.as_ref()), ("main", Some(&gone)));
    let task = desk.started("fix login");
    assert_eq!(task.base_gone, Some(gone));

    // What was picked for one task alone comes before what is kept.
    for (own, name) in [
        (branch("refs/remotes/origin/next"), "origin/next"),
        (ChosenStart::Automatic {}, "main"),
    ] {
        let own = ForThisTask {
            starts_from: Some(own),
            place: None,
            ..ForThisTask::default()
        };
        let Preview::Would {
            from, base_gone, ..
        } = desk.preview_of(&own)
        else {
            panic!("{name}")
        };
        assert_eq!((&*from.name, base_gone), (name, None));
    }
}

/// Each stands for a place that was usable as it was kept.
#[test]
fn a_kept_place_that_cannot_be_used_starts_nothing_and_says_which() {
    let desk = Desk::new();
    desk.repository("other");
    fs::create_dir(desk.at("elsewhere")).unwrap();
    let trees = desk.at("trees");
    let away = || fs::rename(&trees, desk.at("away")).unwrap();
    let back = || fs::rename(desk.at("away"), &trees).unwrap();
    desk.keep_place("shop", "trees");
    let refused = |what: &str, inside: Option<PathBuf>| {
        let before = desk.all_there_is();
        let why = unusable(trees.clone(), inside);
        let preview = desk.preview_of(&ForThisTask::default());
        assert_eq!(preview, Preview::Refused { why: why.clone() }, "{what}");
        assert_eq!(
            desk.start("fix login"),
            StartAnswer::Refused { why },
            "{what}"
        );
        assert_eq!(desk.all_there_is(), before, "{what}");
        assert_eq!(fs::read_dir(desk.at("elsewhere")).unwrap().count(), 0);
        desk.settings_of("shop").place.kept.unwrap().stands
    };

    away();
    assert_eq!(refused("gone", None), PlaceStands::Gone);
    std::os::unix::fs::symlink(desk.at("elsewhere"), &trees).unwrap();
    assert_eq!(refused("a link", None), PlaceStands::Gone);
    fs::remove_file(&trees).unwrap();
    fs::write(&trees, "").unwrap();
    assert_eq!(refused("a file", None), PlaceStands::Gone);
    fs::remove_file(&trees).unwrap();
    back();

    let allow = |mode| fs::set_permissions(&trees, fs::Permissions::from_mode(mode)).unwrap();
    allow(0o555);
    assert_eq!(refused("closed", None), PlaceStands::Gone);
    allow(0o755);

    away();
    desk.repository("trees");
    let inside = refused("a repository now", Some(trees.clone()));
    assert_eq!(inside, PlaceStands::InsideAnother);
    fs::remove_dir_all(&trees).unwrap();
    back();
    // Another place for this task alone is not held up by it, and the person's own way back works.
    away();
    let own = ForThisTask {
        starts_from: None,
        place: Some(ChosenPlace::Beside {}),
        ..ForThisTask::default()
    };
    let ask = Ask {
        own,
        ..desk.ask("fix login")
    };
    let answer = desk.work.start(&Turns::of_the_app(), &ask);
    assert!(matches!(answer, StartAnswer::Started { .. }), "{answer:?}");
}

#[test]
fn a_link_above_the_place_is_no_way_to_it() {
    let desk = Desk::new();
    desk.keep_place("shop", "disk/trees");
    fs::rename(desk.at("disk"), desk.at("away")).unwrap();
    fs::create_dir_all(desk.at("bait/trees")).unwrap();
    std::os::unix::fs::symlink(desk.at("bait"), desk.at("disk")).unwrap();
    let why = unusable(desk.at("disk/trees"), None);
    assert_eq!(desk.start("fix login"), StartAnswer::Refused { why });
    assert_eq!(fs::read_dir(desk.at("bait/trees")).unwrap().count(), 0);
}

#[test]
fn a_place_inside_a_repository_or_its_git_folder_is_not_taken() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    git(&desk.root, &["clone", "-q", "--bare", "shop", "bare.git"]);
    fs::create_dir_all(desk.at("shop/trees")).unwrap();
    let pick = |folder: &str| desk.work.pick_place(&shop, &desk.at(folder)).map(|_| ());
    for (folder, inside) in [
        ("shop", "shop"),
        ("shop/trees", "shop"),
        ("shop/.git/refs", "shop/.git"),
        ("bare.git", "bare.git"),
        ("bare.git/objects", "bare.git"),
    ] {
        let why = unusable(desk.at(folder), Some(desk.at(inside)));
        assert_eq!(pick(folder), Err(why), "{folder}");
    }
    assert_eq!(pick("nowhere"), Err(unusable(desk.at("nowhere"), None)));

    desk.ignore_here("/trees/\n");
    desk.keep_place("shop", "shop/trees");
    assert_eq!(desk.started("login").folder, desk.at("shop/trees/login"));

    // A bare repository beside its worktrees, in a folder whose `.git` names it.
    fs::create_dir(desk.at("together")).unwrap();
    git(
        &desk.root,
        &["clone", "-q", "--bare", "shop", "together/.bare"],
    );
    fs::write(desk.at("together/.git"), "gitdir: ./.bare\n").unwrap();
    let one = desk.at("together/one");
    git(
        &desk.at("together"),
        &["worktree", "add", "-q", "one", "main"],
    );
    desk.keep_place("together/one", "together");
    let task = desk.start_in(&one, "search");
    assert_eq!(task.folder, desk.at("together/search"));
}

/// While the start waits for its turn, the place it looked at becomes a link to another folder, or
/// another repository.
#[test]
fn a_place_swapped_while_a_start_waits_gets_no_folder() {
    let link = |desk: &Desk| {
        fs::remove_dir(desk.at("trees")).unwrap();
        std::os::unix::fs::symlink(desk.at("bait"), desk.at("trees")).unwrap();
    };
    let repository = |desk: &Desk| {
        fs::remove_dir(desk.at("trees")).unwrap();
        desk.repository("trees");
    };
    swapped_while_a_start_waits(link);
    swapped_while_a_start_waits(repository);
}

fn swapped_while_a_start_waits(swap: impl Fn(&Desk)) {
    let desk = Desk::new();
    desk.keep_place("shop", "trees");
    fs::create_dir(desk.at("bait")).unwrap();
    let turns = Turns::of_the_app();
    let turn = turns.wait([Claim::repository(&desk.at("shop"))]).unwrap();
    let before = git(&desk.at("shop"), &["for-each-ref"]);
    let (work, ask) = (desk.work.clone(), desk.ask("fix login"));
    let start = thread::spawn(move || work.start(&Turns::of_the_app(), &ask));
    until(|| !desk.kept().is_empty(), || "it waits".into());
    swap(&desk);
    drop(turn);
    let (_, ended, said, left) = failed(start.join().unwrap());
    assert_eq!((ended, left.is_nothing()), (SetUpEnd::Failed, true));
    assert!(
        said[0].starts_with(desk.at("trees").to_str().unwrap()),
        "{said:?}"
    );
    assert!(!desk.at("trees/fix-login").exists());
    assert_eq!(git(&desk.at("shop"), &["for-each-ref"]), before);
}

/// The repository's own hook puts another folder in the place of the one Git made.
#[test]
fn no_agent_opens_in_a_folder_that_was_replaced_since_it_was_made() {
    let desk = Desk::new();
    desk.hook("here=$(pwd); cd ..; mv \"$here\" \"$here-away\"; mkdir \"$here\"");
    let StartAnswer::WithoutAgent { why, task } = desk.start("fix login") else {
        panic!("an agent opened in it")
    };
    assert_eq!(why, UnopenedAgent::Folder(Refusal::FolderReplaced));
    assert!(task.terminals.is_empty() && desk.calls().is_empty());
    let told = serde_json::to_value(why).unwrap();
    assert_eq!(told, json!({ "is": "folderReplaced" }));
}

#[test]
fn a_value_that_is_damaged_alone_counts_as_not_kept_and_is_named() {
    let desk = Desk::new();
    desk.keep_for("shop", &prefix("fix/")).unwrap();
    desk.keep_place("shop", "trees");
    let whole = fs::read_to_string(desk.settings_file()).unwrap();
    fs::write(desk.settings_file(), whole.replace("fix/", "a b")).unwrap();
    let Preview::Would {
        branch,
        folder,
        settings_file,
        unreadable,
        ..
    } = desk.preview_of(&ForThisTask::default())
    else {
        panic!("it would start")
    };
    assert_eq!((settings_file, &*branch), (SettingsFile::Read, "fix-login"));
    assert_eq!(folder, desk.at("trees/fix-login"));
    assert_eq!(unreadable, [SettingName::Prefix]);
    assert_eq!(desk.settings_of("shop").unreadable, [SettingName::Prefix]);
    let to = None;
    desk.keep_for("shop", &NewTaskSetting::Prefix { to })
        .unwrap();
    assert_eq!(desk.settings_of("shop").unreadable, []);
    assert!(desk.settings_of("shop").place.kept.is_some());
}

#[test]
fn a_picked_folder_counts_for_its_project_alone() {
    let desk = Desk::new();
    desk.repository("other");
    fs::create_dir(desk.at("trees")).unwrap();
    let place = desk.pick("other", "trees");
    assert_eq!(desk.pick("other", "trees").id, place.id);
    let to = picked(&place);
    let own = ForThisTask {
        starts_from: None,
        place: Some(to.clone()),
        ..ForThisTask::default()
    };
    let why = Refusal::PlaceNotPicked;
    assert_eq!(desk.preview_of(&own), Preview::Refused { why: why.clone() });
    let ask = Ask {
        own,
        ..desk.ask("fix login")
    };
    let answer = desk.work.start(&Turns::of_the_app(), &ask);
    assert_eq!(answer, StartAnswer::Refused { why });
    let refused = desk.keep_for("shop", &NewTaskSetting::Place { to });
    assert_eq!(refused, Err(SettingNotKept::NoSuchChoice));
    assert!(!desk.settings_file().exists());

    let mut only_shop = SETTINGS;
    only_shop.is_granted = |folder| folder.ends_with("shop");
    let work = StartedWork::new(
        only_shop,
        desk.work.host.clone(),
        Accounts::default(),
        SignIns::default(),
    );
    let refused = work.pick_place(&desk.at("other"), &desk.at("trees"));
    assert_eq!(refused, Err(Refusal::NotGranted));
    assert_eq!(
        work.new_task_settings(&desk.at("other")),
        Err(Refusal::NotGranted)
    );
}

#[test]
fn two_projects_with_one_place_get_a_folder_each_also_at_once() {
    let desk = Desk::new();
    desk.repository("other");
    for name in ["shop", "other"] {
        desk.keep_place(name, "trees");
    }
    desk.hook(&desk.waits());
    let first = desk.start_as_far_as_began("login");
    let second = desk.start_in(&desk.at("other"), "login");
    fs::write(desk.at("go"), "").unwrap();
    assert!(matches!(first.join().unwrap(), StartAnswer::Started { .. }));
    assert_eq!(second.branch, "login-2");
    assert_eq!(second.folder, desk.at("trees/login-2"));
    let third = desk.start_in(&desk.at("other"), "login");
    assert_eq!(third.folder, desk.at("trees/login-3"));
}

#[test]
fn an_undo_brings_back_what_stood_before() {
    let desk = Desk::new();
    desk.repository("other");
    let prefix_now = || desk.settings_of("shop").prefix;
    desk.keep_for("shop", &prefix("a/")).unwrap();
    let SettingUndo(id) = desk.keep_for("shop", &prefix("b/")).unwrap();
    let undo = |id: &str| NewTaskSetting::Undo { id: text(id) };
    let elsewhere = desk.keep_for("other", &undo(&id));
    assert_eq!(elsewhere, Err(SettingNotKept::NoSuchChoice));
    let SettingUndo(again) = desk.keep_for("shop", &undo(&id)).unwrap();
    assert_eq!(prefix_now().as_deref(), Some("a/"));
    desk.keep_for("shop", &undo(&again)).unwrap();
    assert_eq!(prefix_now().as_deref(), Some("b/"));
}

#[test]
fn a_damaged_file_starts_a_task_atlas_s_own_way_and_is_left_as_it_is() {
    let desk = Desk::new();
    let SettingUndo(undo) = desk.keep_for("shop", &prefix("fix/")).unwrap();
    let whole = fs::read_to_string(desk.settings_file()).unwrap();
    // Read a moment ago with the prefix.
    let Preview::Would { branch, .. } = desk.preview_of(&ForThisTask::default()) else {
        panic!("it would start")
    };
    assert_eq!(branch, "fix/fix-login");
    let damaged = whole.get(..whole.len() - 4).unwrap();
    fs::write(desk.settings_file(), damaged).unwrap();
    let Preview::Would {
        branch,
        settings_file,
        ..
    } = desk.preview_of(&ForThisTask::default())
    else {
        panic!("it would start")
    };
    assert_eq!(
        (&*branch, settings_file),
        ("fix-login", SettingsFile::Damaged)
    );
    assert_eq!(desk.started("fix login").branch, "fix-login");
    assert_eq!(desk.settings_of("shop").file, SettingsFile::Damaged);
    for setting in [
        prefix("fix/"),
        prefix(""),
        NewTaskSetting::Undo { id: text(&undo) },
    ] {
        let kept = desk.keep_for("shop", &setting);
        assert_eq!(kept, Err(SettingNotKept::FileUnread), "{setting:?}");
    }
    assert_eq!(fs::read_to_string(desk.settings_file()).unwrap(), damaged);
}
