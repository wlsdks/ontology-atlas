//! The file a relative link leads to, read from the folder of the note that holds it.

/// `written`, a `/`-separated path, taken from `folder`; both lie below the vault. `None` when a
/// `..` leads out of the vault, where no note of it can be.
pub fn path_from_folder(folder: &str, written: &str) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for part in folder.split('/').chain(written.split('/')) {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            name => parts.push(name),
        }
    }
    Some(parts.join("/"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_is_taken_from_the_folder_and_one_out_of_the_vault_is_none() {
        let from = |written| path_from_folder("domains/shop", written);
        assert_eq!(from("./pay.md").as_deref(), Some("domains/shop/pay.md"));
        assert_eq!(from("../../README.md").as_deref(), Some("README.md"));
        assert_eq!(from("../../../README.md"), None);
        assert_eq!(from("../../../vault/README.md"), None);
        assert_eq!(path_from_folder("", "../README.md"), None);
    }
}
