//! What an earlier Atlas wrote when it ran an agent itself, and nothing reads any more.

use std::io;
use std::path::Path;

use crate::isolation::{agents_with_a_linked_sign_in, gone};

/// What Atlas noted of npm's cache, which itself is the person's.
const NOTE_OF_THE_CACHE: [&str; 2] = ["npx-cache-place", "1"];
const CODEX_SETTINGS: &str = "config.toml";

/// At the app's start, since no press takes away what the person never saw. The chats of the time stay.
pub fn remove_what_an_earlier_atlas_left(app_data_dir: &Path) {
    let tell = |name: &str, removed: io::Result<()>| {
        if let Err(error) = removed {
            log::warn!("left behind: {name} stays: {error}");
        }
    };
    let note = "place.json";
    tell(
        note,
        remove(app_data_dir, NOTE_OF_THE_CACHE, note, Only::AFile),
    );
    for agent in agents_with_a_linked_sign_in() {
        let folders = ["agent-config", agent.id];
        let settings = remove(app_data_dir, folders, CODEX_SETTINGS, Only::AFile);
        tell(CODEX_SETTINGS, settings);
        // A file there is a sign-in of its own, which goes when the person removes the agent.
        let link = agent.credentials_file;
        tell(link, remove(app_data_dir, folders, link, Only::ALink));
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Only {
    AFile,
    ALink,
}

/// Then each folder on the way that is empty.
fn remove(app_data_dir: &Path, folders: [&str; 2], name: &str, only: Only) -> io::Result<()> {
    let mut way = vec![app_data_dir.to_path_buf()];
    for folder in folders {
        let next = way
            .last()
            .map_or_else(Default::default, |above| above.join(folder));
        // What a link leads to is not Atlas's.
        if !std::fs::symlink_metadata(&next).is_ok_and(|found| found.is_dir()) {
            return Ok(());
        }
        way.push(next);
    }
    let Some(file) = way.last().map(|last| last.join(name)) else {
        return Ok(());
    };
    let is_ours = std::fs::symlink_metadata(&file).is_ok_and(|found| match only {
        Only::AFile => found.is_file(),
        Only::ALink => found.is_symlink(),
    });
    if !is_ours {
        return Ok(());
    }
    gone(std::fs::remove_file(file))?;
    for folder in way.iter().skip(1).rev() {
        // It refuses one that still holds something.
        if std::fs::remove_dir(folder).is_err() {
            break;
        }
    }
    Ok(())
}

#[cfg(test)]
#[cfg(unix)]
mod tests {
    use std::fs;
    use std::os::unix::fs::symlink;

    use super::*;
    use crate::test_folder::TestFolder;

    const CODEX: &str = "agent-config/codex-acp";

    fn planted(folder: &Path, files: &[&str]) {
        for file in files {
            let file = folder.join(file);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, "kept").unwrap();
        }
    }

    #[test]
    fn what_an_earlier_atlas_wrote_goes_and_what_is_the_persons_stays() {
        let place = TestFolder::new("left-behind");
        let (app, home) = (place.join("app"), place.join("home"));
        planted(&home, &[".codex/auth.json", ".npm/_npx/1/package.json"]);
        let chat = format!("{CODEX}/sessions/2026/a.jsonl");
        let newer = "npx-cache-place/2/place.json";
        let of_atlas = format!("{CODEX}/config.toml");
        planted(
            &app,
            &[&of_atlas, "npx-cache-place/1/place.json", newer, &chat],
        );
        symlink(
            home.join(".codex/auth.json"),
            app.join(CODEX).join("auth.json"),
        )
        .unwrap();

        remove_what_an_earlier_atlas_left(&app);

        for gone in [
            &of_atlas,
            "npx-cache-place/1",
            "agent-config/codex-acp/auth.json",
        ] {
            assert!(fs::symlink_metadata(app.join(gone)).is_err(), "{gone}");
        }
        for kept in [&chat, newer] {
            assert!(app.join(kept).is_file(), "{kept}");
        }
        for kept in [".codex/auth.json", ".npm/_npx/1/package.json"] {
            assert_eq!(fs::read(home.join(kept)).unwrap(), b"kept", "{kept}");
        }
    }

    #[test]
    fn folders_that_held_nothing_else_go_too_and_a_second_start_finds_nothing() {
        let app = TestFolder::new("left-behind-alone");
        planted(
            &app,
            &[
                "agent-config/codex-acp/config.toml",
                "npx-cache-place/1/place.json",
            ],
        );
        for _ in 0..2 {
            remove_what_an_earlier_atlas_left(&app);
            assert_eq!(fs::read_dir(&*app).unwrap().count(), 0);
        }
    }

    #[test]
    fn nothing_behind_a_link_is_touched_and_a_sign_in_that_is_a_file_stays() {
        let place = TestFolder::new("left-behind-links");
        let (app, theirs) = (place.join("app"), place.join("theirs"));
        planted(&theirs, &["config.toml", "auth.json", "1/place.json"]);
        planted(&app, &["agent-config/claude-acp/settings.json"]);
        symlink(&theirs, app.join(CODEX)).unwrap();
        symlink(&theirs, app.join("npx-cache-place")).unwrap();
        remove_what_an_earlier_atlas_left(&app);
        for kept in ["config.toml", "auth.json", "1/place.json"] {
            assert!(theirs.join(kept).is_file(), "{kept}");
        }

        fs::remove_file(app.join(CODEX)).unwrap();
        planted(&app, &["agent-config/codex-acp/auth.json"]);
        remove_what_an_earlier_atlas_left(&app);
        assert!(app.join(CODEX).join("auth.json").is_file());
    }
}
