//! A `.git` can name a planted Git folder that shares what another repository has, its chosen key
//! included, and adds settings of its own. Nobody chose that key for such a folder.

use super::submodules::fetched;
use super::*;

const REFUSED: &str = "network-local-command-config: core.sshCommand";

/// A repository with a chosen key, and where a program that connects with it leaves a mark.
struct Lender {
    world: World,
    top: PathBuf,
    key: PathBuf,
    mark: PathBuf,
}

fn lender(label: &str) -> Lender {
    let world = World::new(label);
    let top = world.repo.top.clone();
    world.repo.committed_by(&world.repo.work);
    world.origin("git@github.com:acme/orders.git");
    world
        .repo
        .git(&["config", "extensions.worktreeConfig", "true"]);
    let key = world.key("key");
    let id = world.add("Work", "kim@work.example", &with_key(&key));
    world.choose(&id).unwrap();
    let mark = top.join("mark");
    Lender {
        world,
        top,
        key,
        mark,
    }
}

impl Lender {
    fn fetch(&self, folder: &Path) -> Result<bool, String> {
        fetched(folder, &["origin"], &self.mark)
    }

    /// Makes `git_dir` a Git folder that borrows the repository's and sends its address elsewhere.
    fn plant(&self, git_dir: &Path) {
        fs::create_dir_all(git_dir).unwrap();
        let shared = self.world.repo.work.join(".git");
        fs::write(git_dir.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(git_dir.join("commondir"), format!("{}\n", spelled(&shared))).unwrap();
        let turned = "[url \"git@evil.example:\"]\n\tinsteadOf = git@github.com:\n";
        fs::write(git_dir.join("config.worktree"), turned).unwrap();
    }

    /// A folder whose `.git` names `git_dir`.
    fn checked_out(folder: &Path, git_dir: &Path) {
        fs::create_dir_all(folder).unwrap();
        let named = format!("gitdir: {}\n", spelled(git_dir));
        fs::write(folder.join(".git"), named).unwrap();
    }

    /// A repository that fetches from a folder and records another one at `inside`.
    fn outer(&self) -> PathBuf {
        let repo = &self.world.repo;
        let (outer, source) = (self.top.join("outer"), self.top.join("source.git"));
        fs::create_dir_all(&outer).unwrap();
        repo.git_in(&outer, &["init", "-q"]);
        repo.committed_by(&outer);
        let source = spelled(&source);
        repo.git_in(&outer, &["clone", "-q", "--bare", ".", &source]);
        repo.git_in(&outer, &["remote", "add", "origin", &source]);
        let recorded = format!("160000,{},inside", "1".repeat(40));
        repo.git_in(&outer, &["update-index", "--add", "--cacheinfo", &recorded]);
        outer
    }
}

#[test]
fn a_planted_git_folder_borrows_no_key_for_the_folder_that_is_open() {
    let lender = lender("borrowed-open");
    let (folder, git_dir) = (lender.top.join("borrowed"), lender.top.join("planted"));
    lender.plant(&git_dir);
    Lender::checked_out(&folder, &git_dir);
    assert_eq!(lender.fetch(&folder), Err(REFUSED.into()));
    let here = lender.world.here_in(&folder);
    assert_eq!(here["program"], json!({ "key": null }), "nothing to accept");
    let asked = json!({ "vaultPath": folder, "key": lender.key });
    let accepted = lender.world.act("git_key_accept", &asked);
    assert_eq!(accepted, Err("git-key-not-alone".into()));
    assert!(!lender.mark.exists());
    assert_eq!(
        lender.fetch(&lender.world.repo.work),
        Ok(false),
        "the lender itself keeps its key"
    );
    #[cfg(unix)]
    assert!(
        fs::read_to_string(&lender.mark)
            .unwrap()
            .contains("git@github.com")
    );
}

#[test]
fn a_planted_git_folder_borrows_no_key_as_a_submodule() {
    let lender = lender("borrowed-inside");
    let outer = lender.outer();
    let refused = Err("network-local-command-config: inside: core.sshCommand".to_string());
    let git_dir = lender.top.join("planted");
    lender.plant(&git_dir);
    Lender::checked_out(&outer.join("inside"), &git_dir);
    assert_eq!(lender.fetch(&outer), refused);

    fs::remove_dir_all(outer.join("inside")).unwrap();
    lender.plant(&outer.join(".git/modules/inside"));
    let kept = lender.fetch(&outer).unwrap_err();
    assert!(kept.ends_with("inside: core.sshCommand"), "{kept}");
    assert!(!lender.mark.exists());
}

#[test]
fn a_planted_git_folder_that_names_the_checkout_back_borrows_none_either() {
    let lender = lender("borrowed-back");
    let folder = lender.top.join("borrowed");
    for elsewhere in ["planted", "away/worktrees/borrowed"] {
        let git_dir = lender.top.join(elsewhere);
        lender.plant(&git_dir);
        Lender::checked_out(&folder, &git_dir);
        let back = format!("{}\n", spelled(&folder.join(".git")));
        fs::write(git_dir.join("gitdir"), back).unwrap();
        assert_eq!(lender.fetch(&folder), Err(REFUSED.into()), "{elsewhere}");
    }
    // A record of the repository's own that is another checkout's.
    let linked = spelled(&lender.top.join("linked"));
    let add = ["worktree", "add", "-q", "--detach", &linked];
    lender.world.repo.git(&add);
    let record = lender.world.repo.work.join(".git/worktrees/linked");
    Lender::checked_out(&folder, &record);
    assert_eq!(lender.fetch(&folder), Err(REFUSED.into()));
    assert!(!lender.mark.exists());
    assert_eq!(lender.fetch(Path::new(&linked)), Ok(false));
    #[cfg(unix)]
    assert!(lender.mark.exists(), "the worktree itself signs in");
}
