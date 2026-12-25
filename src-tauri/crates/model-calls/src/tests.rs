use crate::address::host_of;
use std::fs;

pub(crate) fn temp_vault(tag: &str) -> crate::test_folder::TestFolder {
    let dir = crate::test_folder::TestFolder::new(&format!("llm-verify-{tag}"));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn the_recorded_host_is_derived_from_the_url_the_request_actually_uses() {
    assert_eq!(
        host_of("https://api.anthropic.com/v1/models?limit=1"),
        "api.anthropic.com"
    );
    assert_eq!(
        host_of("https://api.openai.com/v1/models"),
        "api.openai.com"
    );
    assert_eq!(host_of("https://example.com"), "example.com");
    assert_eq!(host_of("https://example.com#frag"), "example.com");
}
