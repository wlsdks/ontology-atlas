//! A sandboxed command writes Git objects only to the fix's own store (`sandbox::private_objects`);
//! the repository's shared store stays read-only to it, so no command can delete or overwrite an
//! object the person's branches need. Once a command ends, outside the sandbox, Git itself copies
//! what is new into the shared store: `pack-objects` reads the fix's store and `unpack-objects`
//! names each object again from its content, so a file planted under a wrong name cannot pass for
//! an object it is not. The fix's branch and index then resolve in the person's own Git.

use std::io::Write as _;
use std::process::{Command, Stdio};

use crate::sandbox::private_objects;
use crate::scope::Scope;

/// `git` with only what these commands need: the repository's `.git`, the search path and home.
fn git(scope: &Scope, args: &[&str]) -> Command {
    let mut command = Command::new("git");
    command
        .env_clear()
        .args(args)
        .env("GIT_DIR", &scope.places.common_folder);
    if !scope.path.is_empty() {
        command.env("PATH", &scope.path);
    }
    if let Some(home) = &scope.hidden.home {
        command.env("HOME", home);
    }
    command.env("GIT_TERMINAL_PROMPT", "0");
    command
}

fn output(mut command: Command, input: &[u8]) -> Result<Vec<u8>, String> {
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|err| format!("objects-failed:{err}"))?;
    // Written on its own thread: a pack larger than the pipe would otherwise wait on both ends.
    let writer = child.stdin.take().map(|mut stdin| {
        let input = input.to_vec();
        std::thread::spawn(move || stdin.write_all(&input))
    });
    let done = child
        .wait_with_output()
        .map_err(|err| format!("objects-failed:{err}"))?;
    if let Some(writer) = writer {
        let _ = writer.join();
    }
    if !done.status.success() {
        let said = String::from_utf8_lossy(&done.stderr);
        return Err(format!(
            "objects-failed:{}",
            said.lines().next().unwrap_or("git").trim()
        ));
    }
    Ok(done.stdout)
}

/// Copies every object in the fix's own store into the repository's shared store. Objects the
/// shared store already holds are skipped by `unpack-objects`.
pub fn keep_new_objects(scope: &Scope) -> Result<(), String> {
    let private = private_objects(&scope.places);
    if !private.is_dir() {
        return Ok(());
    }
    // A command may have planted alternates there; the listing below must see this store alone.
    let _ = std::fs::remove_dir_all(private.join("info"));
    let mut list = git(
        scope,
        &[
            "cat-file",
            "--batch-all-objects",
            "--batch-check=%(objectname)",
        ],
    );
    list.env("GIT_OBJECT_DIRECTORY", &private);
    let ids = output(list, &[])?;
    if ids.is_empty() {
        return Ok(());
    }
    let shared = scope.places.common_folder.join("objects");
    let mut pack = git(scope, &["pack-objects", "--stdout", "-q"]);
    pack.env("GIT_OBJECT_DIRECTORY", &private)
        .env("GIT_ALTERNATE_OBJECT_DIRECTORIES", &shared);
    let packed = output(pack, &ids)?;
    output(git(scope, &["unpack-objects", "-q"]), &packed)?;
    Ok(())
}
