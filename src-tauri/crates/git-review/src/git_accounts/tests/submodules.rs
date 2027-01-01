//! A repository inside another one names a program of its own. The outer one's runs start it only where it
//! was chosen for that repository.

use super::*;

/// Whether a Fetch in `folder` came to its end well, where it was not refused. On Unix a program that
/// connects, or one that was planted, only writes its name and its words into `mark`.
#[cfg(unix)]
pub(super) fn fetched(folder: &Path, args: &[&str], mark: &Path) -> Result<bool, String> {
    use git_calls::test_git::{a_turn, stand_in};
    let programs = mark.with_file_name("programs");
    fs::create_dir_all(&programs).unwrap();
    for name in ["ssh", "planted"] {
        let body = format!("echo {name} \"$@\" >> '{}'\nexit 1", mark.display());
        test_git_settings::write_stand_in(&programs.join(name), &body);
    }
    let _git = stand_in::install(&programs, std::time::Duration::from_mins(1));
    let args = [&["fetch"], args].concat();
    git_calls::runner::run_network_git(&a_turn(), folder, &args).map(|ran| ran.success)
}

/// Windows has no stand-in for a program, so what passes the same judgement is not started there:
/// it ends well where the remote is a folder.
#[cfg(not(unix))]
pub(super) fn fetched(folder: &Path, args: &[&str], _: &Path) -> Result<bool, String> {
    let args = [&["fetch"], args].concat();
    git_calls::runner::refuse_named_program(folder, &args)?;
    let url = git_calls::runner::run_git(folder, &["config", "--get", "remote.origin.url"])?;
    Ok(Path::new(url.stdout.trim()).is_absolute())
}

struct Nested {
    world: World,
    inside: PathBuf,
    programs: PathBuf,
    mark: PathBuf,
}

/// The outer repository fetches from a folder, and the one inside over SSH.
fn nested(label: &str) -> Nested {
    let world = World::new(label);
    let top = world.repo.top.clone();
    let (source, outer) = (top.join("source"), top.join("outer.git"));
    fs::create_dir_all(&source).unwrap();
    world.repo.git_in(&source, &["init", "-q"]);
    world.repo.committed_by(&source);
    let source = spelled(&source);
    let add = [
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "add",
        "-q",
        &source,
        "inside",
    ];
    world.repo.git(&add);
    world.repo.committed_by(&world.repo.work);
    let outer = spelled(&outer);
    world.repo.git(&["clone", "-q", "--bare", ".", &outer]);
    world.origin(&outer);
    let inside = world.repo.work.join("inside");
    let set = [
        "remote",
        "set-url",
        "origin",
        "git@github.com:acme/inside.git",
    ];
    world.repo.git_in(&inside, &set);
    let (programs, mark) = (top.join("programs"), top.join("mark"));
    Nested {
        world,
        inside,
        programs,
        mark,
    }
}

impl Nested {
    fn fetch(&self, args: &[&str]) -> Result<bool, String> {
        let args = [args, &["origin"]].concat();
        fetched(&self.world.repo.work, &args, &self.mark)
    }

    fn set_inside(&self, args: &[&str]) {
        let args = [&["config"], args].concat();
        self.world.repo.git_in(&self.inside, &args);
    }
}

#[test]
fn an_account_chosen_in_a_submodule_lets_the_outer_repository_fetch() {
    let nested = nested("accounts-inside");
    let world = &nested.world;
    let (key, other) = (world.key("key"), world.key("other"));
    let inner = world.add("Inner", "kim@inner.example", &with_key(&key));
    let listed = json!({ "kind": "listed", "id": inner });
    world.choose_in(&nested.inside, &listed, None).unwrap();
    assert_eq!(nested.fetch(&[]), Ok(true));
    assert_eq!(world.here()["program"], json!(null));
    assert_eq!(world.here_in(&nested.inside)["program"], json!(null));

    let refused = || Err("network-local-command-config: inside: core.sshCommand".to_string());
    let planted = spelled(&nested.programs.join("planted"));
    let line = command_of(&key);
    for changed in [
        command_of(&other),
        format!("{line} -v"),
        format!("{line}; {planted}"),
        planted.clone(),
    ] {
        nested.set_inside(&["core.sshCommand", &changed]);
        assert_eq!(nested.fetch(&[]), refused(), "{changed}");
    }
    nested.set_inside(&["core.sshCommand", &line]);
    for name in [
        "remote.origin.uploadpack",
        "credential.helper",
        "core.gitProxy",
    ] {
        nested.set_inside(&[name, &planted]);
        assert!(nested.fetch(&[]).is_err(), "{name}");
        nested.set_inside(&["--unset", name]);
    }
    nested.set_inside(&["--add", "core.sshCommand", &line]);
    assert_eq!(nested.fetch(&[]), refused(), "named twice");
    nested.set_inside(&["--replace-all", "core.sshCommand", &line]);
    assert_eq!(nested.fetch(&[]), Ok(true));
    world.repo.git(&["config", "core.sshCommand", &planted]);
    assert_eq!(
        nested.fetch(&[]),
        Err("network-local-command-config: core.sshCommand".into()),
        "what was chosen inside is not chosen around it"
    );
    assert!(!nested.mark.exists());
}

#[test]
fn a_key_chosen_around_a_submodule_is_not_chosen_inside_it() {
    let nested = nested("accounts-around");
    let world = &nested.world;
    let key = world.key("key");
    let outer = world.add("Outer", "kim@outer.example", &with_key(&key));
    world.choose(&outer).unwrap();
    assert_eq!(nested.fetch(&[]), Ok(true));
    nested.set_inside(&["core.sshCommand", &command_of(&key)]);
    let refused = Err("network-local-command-config: inside: core.sshCommand".to_string());
    assert_eq!(nested.fetch(&[]), refused);
    // The same where only its Git folder is left.
    world
        .repo
        .git(&["submodule", "deinit", "-q", "-f", "inside"]);
    let kept = nested.fetch(&[]).unwrap_err();
    assert!(kept.ends_with("inside: core.sshCommand"), "{kept}");
    assert!(!nested.mark.exists());
}

#[cfg(unix)]
#[test]
fn each_repository_signs_in_with_the_key_that_was_chosen_for_it() {
    let nested = nested("accounts-each");
    let world = &nested.world;
    let (around, within) = (world.key("around"), world.key("within"));
    let outer = world.add("Outer", "kim@outer.example", &with_key(&around));
    let inner = world.add("Inner", "kim@inner.example", &with_key(&within));
    world.choose(&outer).unwrap();
    let listed = json!({ "kind": "listed", "id": inner });
    world.choose_in(&nested.inside, &listed, None).unwrap();
    assert_eq!(nested.fetch(&["--recurse-submodules=yes"]), Ok(false));
    let started = fs::read_to_string(&nested.mark).unwrap();
    assert!(started.contains(within.to_str().unwrap()), "{started}");
    assert!(!started.contains(around.to_str().unwrap()), "{started}");
}

#[test]
fn a_submodule_keeps_its_account_in_a_worktree_of_its_own_and_where_it_was_moved() {
    let nested = nested("accounts-moved");
    let world = &nested.world;
    let key = world.key("key");
    let inner = world.add("Inner", "kim@inner.example", &with_key(&key));
    let listed = json!({ "kind": "listed", "id": inner });
    world.choose_in(&nested.inside, &listed, None).unwrap();

    let linked = world.repo.top.join("linked");
    let place = spelled(&linked);
    let add = ["worktree", "add", "-q", "--detach", &place];
    world.repo.git_in(&nested.inside, &add);
    assert_eq!(world.here_in(&linked)["program"], json!(null));
    assert_eq!(fetched(&linked, &["origin"], &nested.mark), Ok(false));
    #[cfg(unix)]
    assert!(
        fs::read_to_string(&nested.mark)
            .unwrap()
            .contains(key.to_str().unwrap())
    );

    world.repo.git(&["mv", "inside", "moved"]);
    assert_eq!(nested.fetch(&[]), Ok(true));
    let moved = world.repo.work.join("moved");
    assert_eq!(world.here_in(&moved)["program"], json!(null));
}
