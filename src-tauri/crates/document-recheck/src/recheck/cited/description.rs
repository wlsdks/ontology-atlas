//! What a document says, as a person is asked about it: the paragraphs above its first section,
//! without the cites and marks of its writing.

use std::sync::LazyLock;

use confined_files::PlainParts;
use regex::Regex;

use connected_code::code_reader::refusal::path_refusal;
use granted_vault::GrantedVault;

static CITE_IN_BRACKETS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\s*\([^()]*[:#]L\d+[^()]*\)").expect("the pattern is a valid literal")
});
static LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[\[(?:[^\]|]*\|)?([^\]]+)\]\]|\[([^\]]+)\]\([^)]*\)")
        .expect("the pattern is a valid literal")
});

/// The most a document may hold for its description to be read.
const DOCUMENT_MAX_BYTES: u64 = 4 * 1024 * 1024;

/// The description a Markdown document of the vault has on disk now.
pub(super) fn description_in(vault: &GrantedVault, document: &str) -> Option<String> {
    if path_refusal(document).is_some() || !document.ends_with(".md") {
        return None;
    }
    // Not `GrantedVault::read_text`, which answers nothing on Windows.
    let parts: Vec<&str> = document.split('/').collect();
    let parts = PlainParts::new(&parts).ok()?;
    let file = vault
        .open()
        .ok()?
        .read_plain_file(&parts, DOCUMENT_MAX_BYTES);
    let text = String::from_utf8(file.ok()?.bytes).ok()?;
    Some(description_of(&text)).filter(|said| !said.is_empty())
}

/// O(text).
fn description_of(text: &str) -> String {
    let mut fences = 0;
    let mut lead = String::new();
    for line in text.lines() {
        if fences < 2 && line.trim_end() == "---" {
            fences += 1;
        } else if fences == 1 {
            // The frontmatter says no sentence.
        } else if line.starts_with('#') {
            // The title and `## Definition` stand before the first sentence, a section after it.
            if !lead.trim().is_empty() {
                break;
            }
        } else {
            lead.push_str(line);
            lead.push('\n');
        }
    }
    let without_cites = CITE_IN_BRACKETS.replace_all(&lead, "");
    let without_links = LINK.replace_all(&without_cites, "$1$2");
    without_links
        .split("\n\n")
        .map(|paragraph| {
            let words: Vec<&str> = paragraph.split_whitespace().collect();
            words.join(" ").replace("**", "").replace('`', "")
        })
        .filter(|paragraph| !paragraph.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_description_is_read_without_its_cites_links_and_marks() {
        let text = "---\ntitle: Pay\n---\n# Pay\n\n## Definition\n\nTakes a **card** payment, see [the rules](rules.md) and [[refund|refunds]].\n\nCharges once\nper `orderId` (`src/pay.ts:L3-L5`).\n\n## Includes\nReceipts.\n";
        assert_eq!(
            description_of(text),
            "Takes a card payment, see the rules and refunds.\n\nCharges once per orderId."
        );
        assert_eq!(description_of("---\ntitle: Pay\n---\n## Includes\n"), "");
    }

    #[test]
    fn only_a_markdown_document_with_an_ordinary_name_is_read() {
        let folder = tempfile::tempdir().unwrap();
        for name in ["pay.md", "pay.txt", ".env.md"] {
            std::fs::write(folder.path().join(name), "Pays once.\n").unwrap();
        }
        let vault = GrantedVault::at(folder.path());
        let read = |name| description_in(&vault, name);
        assert_eq!(read("pay.md").as_deref(), Some("Pays once."));
        for name in ["pay.txt", ".env.md", "../pay.md", "gone.md"] {
            assert_eq!(read(name), None, "{name}");
        }
    }
}
