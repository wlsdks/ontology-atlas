//! The file chooser a person links a concept to its code with. No file is opened; the page writes the
//! path as any other hand edit.

use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;

use folder_answers::evidence::{ConceptCodeFolder, LinkedCodeFile};
use serde::Deserialize;

use command_pool::run_blocking;

/// The concept has no code folder that can be read now, or got another while the chooser was open.
const NO_FOLDER: &str = "concept-code-file-no-folder";

/// The open folder the page asks about, as it names it in every message.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AskedOf {
    pub open_id: u32,
    pub revision: u32,
}

type CodeFolderAnswer = Pin<Box<dyn Future<Output = Result<ConceptCodeFolder, String>> + Send>>;

/// What the chooser asks of the open folder, the code reader and Git. The root names them.
#[derive(Clone, Copy)]
pub(crate) struct ConceptCode {
    /// The folder the code of the concept at a slug is looked for in.
    pub folder: fn(tauri::Webview, AskedOf, String) -> CodeFolderAnswer,
    /// A picked file's path under that folder, or why no concept may name it.
    pub path_in: fn(&Path, &Path) -> Result<String, String>,
    /// Whether a commit could hold the file at that path.
    pub can_be_committed: fn(&Path, &str) -> bool,
}

/// The picked file's path under the code folder of the concept at `slug`, or nothing when the person
/// cancelled. Refuses with [`NO_FOLDER`] or as [`ConceptCode::path_in`] does.
#[tauri::command]
pub(crate) async fn concept_code_file_pick(
    webview: tauri::Webview,
    code: tauri::State<'_, ConceptCode>,
    at: AskedOf,
    slug: String,
    dialog_title: String,
) -> Result<Option<LinkedCodeFile>, String> {
    let code = *code;
    let choose = move |root: &Path| {
        let panel = rfd::FileDialog::new()
            .set_title(dialog_title)
            .set_directory(root);
        panel.pick_file()
    };
    picked(
        code,
        || (code.folder)(webview.clone(), at, slug.clone()),
        choose,
    )
    .await
}

async fn picked(
    code: ConceptCode,
    folder: impl Fn() -> CodeFolderAnswer,
    choose: impl FnOnce(&Path) -> Option<PathBuf>,
) -> Result<Option<LinkedCodeFile>, String> {
    let offered = folder().await?;
    let ConceptCodeFolder::Ready { root, is_compared } = offered.clone() else {
        return Err(NO_FOLDER.into());
    };
    // Not among the work a quit lets finish: a person may leave the chooser open.
    let Some(file) = actor_kit::blocking::in_place(|| choose(Path::new(&root))) else {
        return Ok(None);
    };
    let linked = run_blocking(move || {
        let root = Path::new(&root);
        let path = (code.path_in)(root, &file)?;
        let is_compared = is_compared && (code.can_be_committed)(root, &path);
        Ok(LinkedCodeFile { path, is_compared })
    })
    .await?;
    // The chooser may stand open for long, and an agent can connect another folder meanwhile.
    if folder().await? != offered {
        return Err(NO_FOLDER.into());
    }
    Ok(Some(linked))
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    const CODE: ConceptCode = ConceptCode {
        folder: |_, _, _| Box::pin(async { Ok(ConceptCodeFolder::Unread) }),
        path_in: |root, file| {
            let path = file.strip_prefix(root).map_err(|_| "outside")?;
            Ok(path.display().to_string())
        },
        can_be_committed: |_, path| !path.starts_with("dist"),
    };

    fn ready(root: &str) -> ConceptCodeFolder {
        ConceptCodeFolder::Ready {
            root: root.into(),
            is_compared: true,
        }
    }

    /// Picks `file` while the concept's folder answers `answers`, the first first.
    fn pick(
        answers: Vec<ConceptCodeFolder>,
        file: Option<&str>,
    ) -> Result<Option<LinkedCodeFile>, String> {
        let answers = Mutex::new(answers.into_iter());
        let folder = || -> CodeFolderAnswer {
            let next = answers.lock().unwrap().next().expect("asked too often");
            Box::pin(async { Ok(next) })
        };
        let file = file.map(PathBuf::from);
        tauri::async_runtime::block_on(picked(CODE, folder, move |_| file))
    }

    #[test]
    fn a_file_is_named_under_the_folder_that_was_offered() {
        for (file, is_compared) in [("src/x.ts", true), ("dist/x.js", false)] {
            let linked = LinkedCodeFile {
                path: file.into(),
                is_compared,
            };
            let picked = pick(vec![ready("/a"); 2], Some(&format!("/a/{file}")));
            assert_eq!(picked, Ok(Some(linked)));
        }
        assert_eq!(pick(vec![ready("/a")], None), Ok(None));
    }

    #[test]
    fn a_folder_connected_while_the_chooser_was_open_refuses_the_file() {
        let moved = pick(vec![ready("/a"), ready("/b")], Some("/a/src/x.ts"));
        assert_eq!(moved, Err(NO_FOLDER.into()));
        let unread = pick(vec![ConceptCodeFolder::Unread], Some("/a/src/x.ts"));
        assert_eq!(unread, Err(NO_FOLDER.into()));
    }
}
