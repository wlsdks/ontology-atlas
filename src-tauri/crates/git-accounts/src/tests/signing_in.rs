//! Which key the server lets in, by the log of the system's own `sshd` over a pipe. Every key is made for
//! the test, and `ssh` reads the test's settings in place of the person's. macOS starts no session for an
//! `sshd` without an address and without root, so each connection ends once somebody is let in.

use std::process::Command;
use std::time::Duration;

use git_calls::runner::run_network_git;
use git_calls::test_git::{a_turn, stand_in};

use super::*;

struct Server {
    folder: PathBuf,
    programs: PathBuf,
}

impl Server {
    /// `hosts` is what the person's own settings say of the server.
    fn beside(world: &World, hosts: &str) -> Self {
        let folder = world.repo.top.join("s");
        let programs = folder.join("bin");
        fs::create_dir_all(&programs).unwrap();
        let server = Self { folder, programs };
        for key in ["host", "work", "home"] {
            server.make_key(key);
        }
        let at = |name: &str| server.folder.join(name).display().to_string();
        let sshd = format!(
            "HostKey {}\nAuthorizedKeysFile {}\nStrictModes no\nUsePAM no\nPidFile none\n\
             PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitUserRC no\n",
            at("host"),
            at("allowed"),
        );
        fs::write(at("sshd_config"), sshd).unwrap();
        let ssh = format!(
            "{}\nHost *\n  ProxyCommand /usr/sbin/sshd -i -E {} -f {}\n  UserKnownHostsFile {}\n  \
             GlobalKnownHostsFile /dev/null\n  IdentityAgent none\n  BatchMode yes\n",
            hosts.replace("{folder}", &server.folder.display().to_string()),
            at("log"),
            at("sshd_config"),
            at("known"),
        );
        fs::write(at("ssh_config"), ssh).unwrap();
        let host = fs::read_to_string(at("host.pub")).unwrap();
        fs::write(at("known"), format!("* {host}")).unwrap();
        let ssh = format!("exec /usr/bin/ssh -F '{}' \"$@\"", at("ssh_config"));
        test_git_settings::write_stand_in(&server.programs.join("ssh"), &ssh);
        server
    }

    fn make_key(&self, name: &str) {
        let made = Command::new("/usr/bin/ssh-keygen")
            .args(["-q", "-t", "ed25519", "-N", "", "-C", name, "-f"])
            .arg(self.key(name))
            .status();
        assert!(made.unwrap().success());
    }

    fn key(&self, name: &str) -> PathBuf {
        self.folder.join(name)
    }

    fn allows(&self, keys: &[&str]) {
        let public = |key: &&str| fs::read_to_string(self.key(&format!("{key}.pub"))).unwrap();
        let lines: String = keys.iter().map(public).collect();
        fs::write(self.key("allowed"), lines).unwrap();
        let _ = fs::remove_file(self.key("log"));
    }

    fn fetch(&self, world: &World) -> Result<String, String> {
        let _git = stand_in::install(&self.programs, Duration::from_mins(1));
        let ran = run_network_git(&a_turn(), &world.repo.work, &["fetch", "origin"])?;
        assert!(!ran.success, "no session starts here");
        Ok(ran.stderr)
    }

    /// The key that was let in, and `None` where the server was asked and let nobody in.
    fn let_in(&self) -> Option<&'static str> {
        let log = fs::read_to_string(self.key("log")).unwrap();
        let accepted: Vec<&str> = log
            .lines()
            .filter(|line| line.starts_with("Accepted publickey"))
            .collect();
        assert!(accepted.len() <= 1, "{log}");
        let print = accepted.first()?.rsplit(' ').next()?;
        let is_of = |name: &&&str| {
            let public = self.key(&format!("{name}.pub"));
            let told = Command::new("/usr/bin/ssh-keygen")
                .arg("-lf")
                .arg(public)
                .output();
            String::from_utf8_lossy(&told.unwrap().stdout).contains(print)
        };
        ["work", "home"].iter().find(is_of).copied()
    }

    /// What `ssh` comes to with the words of the repository's own line.
    fn settings_of(&self, world: &World, host: &str) -> Vec<String> {
        let line = world.own("core.sshCommand").unwrap();
        let words = line.strip_prefix("ssh ").unwrap();
        let ssh = self.programs.join("ssh");
        let asked = format!("'{}' -G {words} {host}", ssh.display());
        let told = Command::new("/bin/sh")
            .args(["-c", &asked])
            .output()
            .unwrap();
        let told = String::from_utf8(told.stdout).unwrap();
        told.lines().map(str::to_string).collect()
    }
}

/// Only the person who runs the test has an account on this computer.
fn origin_at(host: &str) -> String {
    let me = Command::new("/usr/bin/id").arg("-un").output().unwrap();
    let me = String::from_utf8(me.stdout).unwrap();
    format!("{}@{host}:acme/app.git", me.trim())
}

#[test]
fn the_chosen_key_signs_in_and_no_other_does_in_its_place() {
    let world = World::new("sign-in");
    let server = Server::beside(
        &world,
        "Host shared.example\n  ControlMaster auto\n  ControlPath {folder}/c\n",
    );
    world.origin(&origin_at("shared.example"));
    let work = world.add("Work", "kim@work.example", &with_key(&server.key("work")));
    world.choose(&work).unwrap();
    server.allows(&["work", "home"]);
    server.fetch(&world).unwrap();
    assert_eq!(server.let_in(), Some("work"));

    server.allows(&["home"]);
    let refused = server.fetch(&world).unwrap();
    assert!(refused.contains("Permission denied"), "{refused}");
    assert_eq!(server.let_in(), None);

    let settings = server.settings_of(&world, "shared.example");
    let of = |name: &str| {
        let lines = settings.iter().filter_map(|line| line.strip_prefix(name));
        lines.map(str::trim).collect::<Vec<_>>()
    };
    let chosen = server.key("work").display().to_string();
    assert_eq!(of("identityfile"), [&chosen, "none"], "no default key");
    assert!(of("controlpath").iter().all(|path| *path == "none"));
    let without = Command::new(server.programs.join("ssh"))
        .args(["-G", "shared.example"])
        .output();
    let without = String::from_utf8(without.unwrap().stdout).unwrap();
    assert!(without.contains("controlpath /"), "the line took it out");
}

#[test]
fn a_host_with_a_key_of_its_own_sees_the_chosen_one_first_and_no_key_when_its_file_is_gone() {
    let world = World::new("sign-alias");
    let server = Server::beside(
        &world,
        "Host github-home\n  HostName github.com\n  IdentityFile {folder}/home\n",
    );
    world.origin(&origin_at("github-home"));
    let key = server.key("work");
    let work = world.add("Work", "kim@work.example", &with_key(&key));
    server.allows(&["home", "work"]);
    server.fetch(&world).unwrap();
    assert_eq!(server.let_in(), Some("home"), "before the choice");

    world.choose(&work).unwrap();
    server.allows(&["home", "work"]);
    server.fetch(&world).unwrap();
    assert_eq!(server.let_in(), Some("work"));

    server.allows(&["home", "work"]);
    fs::rename(&key, server.key("moved")).unwrap();
    let gone = format!("git-key-gone: {}", key.display());
    assert_eq!(server.fetch(&world), Err(gone));
    assert!(!server.key("log").exists(), "the server was not asked");
}

#[test]
fn a_key_file_ssh_would_skip_starts_nothing_where_another_key_would_sign_in() {
    use std::os::unix::fs::PermissionsExt;
    let world = World::new("sign-open");
    let server = Server::beside(
        &world,
        "Host shared.example\n  IdentityFile {folder}/home\n",
    );
    world.origin(&origin_at("shared.example"));
    let key = server.key("work");
    let work = world.add("Work", "kim@work.example", &with_key(&key));
    world.choose(&work).unwrap();
    fs::set_permissions(&key, fs::Permissions::from_mode(0o644)).unwrap();
    server.allows(&["home", "work"]);
    let line = world.own("core.sshCommand").unwrap();
    let words = line.strip_prefix("ssh ").unwrap();
    let ssh = server.programs.join("ssh");
    let by_hand = format!("'{}' {words} shared.example true", ssh.display());
    let _ = Command::new("/bin/sh").args(["-c", &by_hand]).output();
    assert_ne!(server.let_in(), Some("work"), "ssh itself skips the file");

    server.allows(&["home", "work"]);
    let open = format!("git-key-open: {}", key.display());
    assert_eq!(server.fetch(&world), Err(open));
    assert!(!server.key("log").exists(), "the server was not asked");
}
