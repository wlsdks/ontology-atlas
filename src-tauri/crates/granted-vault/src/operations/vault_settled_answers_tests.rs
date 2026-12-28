use serde_json::json;

use super::super::asked_page_tests::Page;
use crate::test_folder::TestFolder;

const SETTLED: &str = "vault_settled_answers";

#[test]
fn a_vault_tells_the_answers_it_holds_as_the_reader_reads_them() {
    let vault = TestFolder::canonical("settled-answers");
    let page = Page::granting(&vault);
    std::fs::write(
        vault.join("shop.md"),
        "---\nkind: domain\ntitle: Shop\ndisplay_ko: 상점\n---\nSells things.\n\nThe shop approves. (a person's answer, 2026-12-22)\n",
    )
    .unwrap();
    let told = page
        .reply_to(SETTLED, &json!({ "vaultPath": *vault, "locale": "ko" }))
        .unwrap();
    assert_eq!(
        told,
        json!([{
            "slug": "shop",
            "line": 8,
            "text": "The shop approves.",
            "stamp": "(a person's answer, 2026-12-22)",
            "date": "2026-12-22",
            "name": "상점",
            "domain": null,
        }])
    );
    // The faked runtime of the browser specs answers with the reader's own shape.
    let root = confined_files::VaultRoot::open(&vault).unwrap();
    let read = vault_document::settled_answers(&root, "ko");
    assert_eq!(told, serde_json::to_value(read).unwrap());
}

#[test]
fn a_folder_nobody_granted_is_refused() {
    let base = TestFolder::canonical("settled-answers-refused");
    let vault = base.join("vault");
    std::fs::create_dir(&vault).unwrap();
    let page = Page::granting(&vault);
    let failure = page
        .reply_to(SETTLED, &json!({ "vaultPath": *base, "locale": "en" }))
        .expect_err("a failure");
    let told = serde_json::to_value(failure.told()).unwrap();
    assert_eq!(told["code"], "vault-root-not-granted");
}
