use serde_json::json;

use super::super::asked_page_tests::Page;
use crate::test_folder::TestFolder;

const OPEN_LINES: &str = "vault_open_lines";

#[test]
fn a_vault_tells_its_open_lines_as_they_are_read_and_counts_a_damaged_document() {
    let vault = TestFolder::canonical("open-lines");
    let page = Page::granting(&vault);
    let write = |name: &str, text: &str| std::fs::write(vault.join(name), text).unwrap();
    write(
        "shop.md",
        "---\nkind: domain\ntitle: Shop\ndisplay_ko: 상점\n---\n## Uncertainty\n\n- [ ] Run it.\n\nNobody agreed the limit.\n",
    );
    write(
        "queue.md",
        "---\nkind: element\n---\n## Uncertainty\n\n- How long?\n",
    );
    write("broken.md", "---\nkind: domain\n");
    let asked = |locale: &str| json!({ "vaultPath": *vault, "locale": locale });
    let told = page.reply_to(OPEN_LINES, &asked("ko")).unwrap();
    assert_eq!(
        told,
        json!({
            "domains": [
                {
                    "domain": { "slug": "shop", "name": "상점" },
                    "lines": [{
                        "slug": "shop",
                        "concept": "상점",
                        "line": 10,
                        "statement": "Nobody agreed the limit.",
                        "section": "Uncertainty",
                    }],
                },
                {
                    "domain": null,
                    "lines": [{
                        "slug": "queue",
                        "concept": "queue",
                        "line": 6,
                        "statement": "How long?",
                        "section": "Uncertainty",
                    }],
                },
            ],
            "documentsRead": 2,
            "documentsUnreadable": 1,
        })
    );
    // The faked runtime of the browser specs answers with the reader's own shape.
    let root = confined_files::VaultRoot::open(&vault).unwrap();
    let read = vault_document::open_lines(&root, "ko");
    assert_eq!(told, serde_json::to_value(read).unwrap());
}

#[test]
fn a_folder_nobody_granted_and_one_that_is_gone_say_so() {
    let base = TestFolder::canonical("open-lines-refused");
    let vault = base.join("vault");
    std::fs::create_dir(&vault).unwrap();
    let page = Page::granting(&vault);
    let code = |folder: &std::path::Path| {
        let failure = page
            .reply_to(OPEN_LINES, &json!({ "vaultPath": folder, "locale": "en" }))
            .expect_err("a failure");
        serde_json::to_value(failure.told()).unwrap()["code"].clone()
    };
    assert_eq!(code(&base), "vault-root-not-granted");
    std::fs::remove_dir_all(&vault).unwrap();
    assert_eq!(code(&vault), "vault-missing");
}
