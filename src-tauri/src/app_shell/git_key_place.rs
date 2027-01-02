//! Where the person shows which SSH key an account signs in with. No file is opened: only its place is
//! answered.

use std::path::PathBuf;

use tauri::{Manager as _, Window};

/// The picked key's place, with the private key beside a picked public one: that is the file `ssh` is
/// given.
#[tauri::command(async)]
pub(crate) fn git_key_pick(window: Window, dialog_title: String) -> Option<PathBuf> {
    actor_kit::blocking::in_place(|| {
        let mut panel = rfd::FileDialog::new()
            .set_title(&dialog_title)
            .set_parent(&window);
        let keys = window.path().home_dir().map(|home| home.join(".ssh"));
        if let Some(keys) = keys.ok().filter(|keys| keys.is_dir()) {
            panel = panel.set_directory(keys);
        }
        panel.pick_file().map(private_beside)
    })
}

fn private_beside(picked: PathBuf) -> PathBuf {
    let private = picked.with_extension("");
    let is_public = picked.extension().is_some_and(|it| it == "pub");
    if is_public && private.is_file() {
        private
    } else {
        picked
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_public_key_names_the_private_one_beside_it() {
        let folder = crate::test_folder::TestFolder::plain("key-place");
        let (private, public) = (folder.join("work"), folder.join("work.pub"));
        std::fs::write(&public, "").unwrap();
        assert_eq!(private_beside(public.clone()), public);
        std::fs::write(&private, "").unwrap();
        assert_eq!(private_beside(public), private);
        assert_eq!(private_beside(private.clone()), private);
    }
}
