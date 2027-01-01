//! What a call keeps of the files it read, and what makes it read them again. Each case plants a
//! vault, calls `LoadedVault::load` and changes the disk between calls.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests plant and change the files of a temporary vault, which the reads then see"
)]

use std::fs;
use std::thread::sleep;
use std::time::Duration;

use confined_files::VaultRoot;
use vault_document::{DocumentCache, FileReadError, LoadedDocument, LoadedVault};

/// Longer than the cache's racy window, so a file written before it counts as settled.
const PAST_THE_RACY_WINDOW: Duration = Duration::from_millis(2_300);

struct Vault {
    _directory: tempfile::TempDir,
    root: VaultRoot,
}

fn vault(files: &[(&str, &str)]) -> Vault {
    let directory = tempfile::tempdir().expect("temp dir");
    let root = VaultRoot::open(directory.path()).expect("vault");
    for (name, text) in files {
        fs::write(root.path().join(name), text).expect("file");
    }
    Vault {
        root,
        _directory: directory,
    }
}

fn titles(vault: &LoadedVault) -> Vec<String> {
    vault
        .documents()
        .iter()
        .map(|document| {
            document
                .frontmatter()
                .text("title")
                .unwrap_or_default()
                .to_string()
        })
        .collect()
}

fn note(title: &str) -> String {
    format!("---\nkind: domain\ntitle: {title}\n---\nbody of {title}\n")
}

#[test]
fn a_settled_file_is_kept_without_being_read_and_a_changed_one_is_read_again() {
    let vault = vault(&[("a.md", &note("A")), ("b.md", &note("B"))]);
    let cache = DocumentCache::new();
    let first = LoadedVault::load(&vault.root, &cache).expect("first load");
    assert_eq!(titles(&first), ["A", "B"]);
    assert_eq!(cache.counts().parses, 2);

    // Two calls inside the racy window read the files again and, bytes unchanged, parse nothing.
    LoadedVault::load(&vault.root, &cache).expect("second load");
    assert_eq!(cache.counts().parses, 2);

    sleep(PAST_THE_RACY_WINDOW);
    // This call reads them once more and finds them settled.
    LoadedVault::load(&vault.root, &cache).expect("settling load");
    let reads = cache.counts().reads;
    LoadedVault::load(&vault.root, &cache).expect("kept load");
    assert_eq!(cache.counts().reads, reads, "a settled file is not opened");

    fs::write(vault.root.path().join("a.md"), note("A changed")).expect("edit");
    let after = LoadedVault::load(&vault.root, &cache).expect("load after the edit");
    assert_eq!(titles(&after), ["A changed", "B"]);
    assert_eq!(
        cache.counts().reads,
        reads + 1,
        "only the changed file is read"
    );
    assert_eq!(cache.counts().parses, 3);
}

#[test]
fn a_file_changed_inside_the_racy_window_is_never_served_stale() {
    let vault = vault(&[("a.md", &note("one"))]);
    let cache = DocumentCache::new();
    for round in 0..20 {
        let title = format!("round {round}");
        fs::write(vault.root.path().join("a.md"), note(&title)).expect("edit");
        let loaded = LoadedVault::load(&vault.root, &cache).expect("load");
        assert_eq!(titles(&loaded), [title]);
    }
}

#[test]
fn a_deleted_file_leaves_the_listing_and_a_new_one_joins_it() {
    let vault = vault(&[("a.md", &note("A")), ("b.md", &note("B"))]);
    let cache = DocumentCache::new();
    LoadedVault::load(&vault.root, &cache).expect("first load");
    fs::remove_file(vault.root.path().join("a.md")).expect("delete");
    fs::write(vault.root.path().join("c.md"), note("C")).expect("new");
    let after = LoadedVault::load(&vault.root, &cache).expect("load");
    assert_eq!(titles(&after), ["B", "C"]);
}

#[test]
fn what_a_cached_document_holds_is_what_a_fresh_read_holds() {
    let text = "---\nkind: capability\ntitle: Pay\ndomain: domains/order\n---\n\nSee [[domains/order]] and [cart](../capabilities/cart.md).\n";
    let vault = vault(&[("pay.md", text)]);
    let cache = DocumentCache::new();
    let listed = LoadedVault::load(&vault.root, &cache).expect("load");
    let listed = listed.documents().first().expect("one").clone();
    let named = LoadedVault::read_named(&vault.root, "pay")
        .expect("named")
        .expect("present");
    assert_eq!(listed.slug(), named.slug());
    assert_eq!(listed.issues(), named.issues());
    assert_eq!(listed.modified_ms(), named.modified_ms());
    assert_eq!(listed.body().expect("body"), named.body().expect("body"));
    assert!(listed.links_to("domains/order").expect("asked"));
    assert!(listed.links_to("capabilities/cart").expect("asked"));
    assert!(!listed.links_to("domains").expect("asked"));
}

#[test]
fn a_body_is_not_served_after_its_file_changed() {
    let vault = vault(&[("pay.md", &note("Pay"))]);
    let cache = DocumentCache::new();
    let listed = LoadedVault::load(&vault.root, &cache).expect("load");
    let document = listed.documents().first().expect("one").clone();
    fs::write(vault.root.path().join("pay.md"), note("Pay, edited")).expect("edit");
    let refused = document
        .body()
        .expect_err("the file is another version now");
    assert!(
        matches!(refused, FileReadError::Changed { .. }),
        "{refused}"
    );
}

#[test]
fn a_document_with_its_body_reads_its_file_once_and_the_cached_one_reads_it_every_time() {
    let vault = vault(&[("pay.md", &note("Pay"))]);
    let cache = DocumentCache::new();
    let listed = LoadedVault::load(&vault.root, &cache).expect("load");
    let kept = listed.documents().first().expect("one").clone();
    let for_the_call = kept.with_its_body().expect("read");

    fs::remove_file(vault.root.path().join("pay.md")).expect("remove");

    let held = for_the_call.body().expect("held");
    assert!(held.contains("Pay"), "{held}");
    assert!(
        matches!(kept.with_its_body(), Err(FileReadError::Changed { .. })),
        "a body that cannot be read is no document with an empty one"
    );
    assert!(
        matches!(kept.body(), Err(FileReadError::Changed { .. })),
        "what the cache holds keeps no text, so the next call reads the file as it is then"
    );
}

#[test]
fn a_second_reading_of_one_call_opens_only_the_notes_that_are_new_or_changed() {
    let vault = vault(&[
        ("gone.md", &note("Gone")),
        ("pay.md", &note("Pay")),
        ("ship.md", &note("Ship")),
    ]);
    let cache = DocumentCache::new();
    let before = LoadedVault::load(&vault.root, &cache).expect("load");
    let earlier = LoadedDocument::with_their_bodies(before.documents(), &[]).expect("read");

    fs::write(vault.root.path().join("ship.md"), note("Shipped later")).expect("write");
    fs::write(vault.root.path().join("new.md"), note("New")).expect("write");
    let after = LoadedVault::load(&vault.root, &cache).expect("load");
    fs::remove_file(vault.root.path().join("gone.md")).expect("remove");

    let later = LoadedDocument::with_their_bodies(after.documents(), &earlier).expect("read");
    let bodies: Vec<_> = later.iter().map(|one| one.body().expect("held")).collect();
    for (body, title) in bodies.iter().zip(["Gone", "New", "Pay", "Shipped later"]) {
        assert!(body.contains(title), "{title}: {body}");
    }
    assert!(
        LoadedDocument::with_their_bodies(after.documents(), &[]).is_err(),
        "a note that nobody read before is read from its file"
    );
}

#[cfg(unix)]
mod unix {
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    fn can_read_anything() -> bool {
        // A process that may read a file with no permission bits (root) cannot plant the case.
        let directory = tempfile::tempdir().expect("temp dir");
        let path = directory.path().join("probe");
        fs::write(&path, "x").expect("probe");
        fs::set_permissions(&path, fs::Permissions::from_mode(0o000)).expect("chmod");
        fs::read(&path).is_ok()
    }

    #[test]
    fn a_file_that_cannot_be_read_fails_the_call_and_does_not_vanish() {
        if can_read_anything() {
            return;
        }
        let vault = vault(&[("a.md", &note("A")), ("locked.md", &note("L"))]);
        let locked = vault.root.path().join("locked.md");
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).expect("chmod");
        let cache = DocumentCache::new();
        let refused = LoadedVault::load(&vault.root, &cache).expect_err("an unreadable file");
        assert_eq!(
            refused.to_string(),
            "Could not read the file of \"locked\": permission denied (EACCES)"
        );
        let named = LoadedVault::read_named(&vault.root, "locked").expect_err("named");
        assert!(named.to_string().contains("EACCES"), "{named}");
    }

    /// A folder the walk could not list is not a folder without notes. A disk error or a run out
    /// of open files ends with no name and no time changed, so a listing that missed a folder is
    /// never kept: the next call walks again and finds the notes once the folder reads. The root
    /// that could not be listed is told as a missed folder, not as an empty vault.
    #[test]
    fn a_listing_that_could_not_read_a_folder_is_never_kept() {
        if can_read_anything() {
            return;
        }
        let planted = ["", "domains"].map(|locked| {
            let vault = vault(&[("a.md", &note("A"))]);
            fs::create_dir(vault.root.path().join("domains")).expect("folder");
            fs::write(vault.root.path().join("domains/b.md"), note("B")).expect("b");
            let folder = if locked.is_empty() {
                vault.root.path().to_path_buf()
            } else {
                vault.root.path().join(locked)
            };
            fs::set_permissions(&folder, fs::Permissions::from_mode(0o000)).expect("lock");
            (vault, folder)
        });
        // Past the window, so the folders' own looks are settled and could vouch.
        sleep(PAST_THE_RACY_WINDOW);
        let seen: Vec<(usize, bool)> = planted
            .iter()
            .map(|(vault, _)| {
                let cache = DocumentCache::new();
                let first = LoadedVault::load(&vault.root, &cache).expect("first load");
                LoadedVault::load(&vault.root, &cache).expect("second load");
                (cache.counts().walks, first.walk_notice().missed_a_folder())
            })
            .collect();
        for (_, folder) in &planted {
            fs::set_permissions(folder, fs::Permissions::from_mode(0o755)).expect("unlock");
        }
        assert_eq!(
            seen,
            [(2, true), (2, true)],
            "(walks over two calls, a missed folder told) with the root, then a folder, locked"
        );
    }

    #[test]
    fn a_pipe_named_like_a_note_is_left_out_and_does_not_hang() {
        let vault = vault(&[("a.md", &note("A"))]);
        let status = std::process::Command::new("mkfifo")
            .arg(vault.root.path().join("pipe.md"))
            .status()
            .expect("run mkfifo");
        assert!(status.success());
        let cache = DocumentCache::new();
        let loaded = LoadedVault::load(&vault.root, &cache).expect("load");
        assert_eq!(titles(&loaded), ["A"]);
    }
}

/// A file another program holds locked cannot be read: the call fails by the file's name instead
/// of answering as if it were not there. (Windows only; a file cannot be planted that way
/// elsewhere.) The hold also locks every byte: on the Windows runner the server's read got past a
/// share mode of 0 alone, and a locked range refuses a read through any other handle (Microsoft,
/// "LockFileEx").
#[cfg(windows)]
#[test]
fn a_file_another_program_holds_locked_fails_the_call() {
    use std::os::windows::fs::OpenOptionsExt;

    let vault = vault(&[("a.md", &note("A")), ("locked.md", &note("L"))]);
    let locked = vault.root.path().join("locked.md");
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&locked)
        .expect("hold the file");
    held.lock().expect("lock the whole file");
    assert!(
        fs::read(&locked).is_err(),
        "the hold keeps other readers out"
    );
    let cache = DocumentCache::new();
    let refused = LoadedVault::load(&vault.root, &cache).expect_err("a locked file");
    assert!(
        matches!(&refused, FileReadError::Unreadable { slug, .. } if slug == "locked"),
        "{refused}"
    );
}

#[test]
fn the_vault_is_walked_again_only_when_a_folder_it_read_gains_or_loses_a_name() {
    let vault = vault(&[("a.md", &note("A"))]);
    fs::create_dir_all(vault.root.path().join("domains/deep")).expect("folders");
    fs::write(vault.root.path().join("domains/deep/b.md"), note("B")).expect("b");
    sleep(PAST_THE_RACY_WINDOW);
    let cache = DocumentCache::new();
    LoadedVault::load(&vault.root, &cache).expect("first load");
    LoadedVault::load(&vault.root, &cache).expect("repeat");
    assert_eq!(
        cache.counts().walks,
        1,
        "no folder changed, so no folder is read"
    );

    // An edit in place moves no folder: the walk is kept and the edit is still read.
    fs::write(
        vault.root.path().join("domains/deep/b.md"),
        note("B changed"),
    )
    .expect("edit");
    let edited = LoadedVault::load(&vault.root, &cache).expect("after the edit");
    assert_eq!(titles(&edited), ["A", "B changed"]);
    assert_eq!(cache.counts().walks, 1);

    // A name added two folders down is listed by a new walk.
    fs::write(vault.root.path().join("domains/deep/c.md"), note("C")).expect("c");
    let grown = LoadedVault::load(&vault.root, &cache).expect("after the new file");
    assert_eq!(titles(&grown), ["A", "B changed", "C"]);
    assert_eq!(cache.counts().walks, 2);
}
