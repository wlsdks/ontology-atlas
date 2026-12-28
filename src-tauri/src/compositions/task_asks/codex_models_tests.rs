use super::*;

#[test]
fn each_start_hears_of_the_account_that_is_signed_in_by_then() {
    let folder = tempfile::tempdir().unwrap();
    let has = folder.path().join("has");
    let line = format!(
        r#"printf '{{"id":2,"result":{{"data":[{{"model":"%s","isDefault":true}}]}}}}\n' "$(cat '{}')"; printf '%s\n' '{}' '{}'; cat > /dev/null"#,
        has.display(),
        r#"{"id":3,"result":{"config":{}}}"#,
        r#"{"id":4,"result":{"account":{"type":"chatgpt"}}}"#,
    );
    let codex = |_: &str, _: &Path| {
        let mut shell = Command::new("/bin/sh");
        shell.args(["-c", &line]);
        Some(shell)
    };
    for model in ["luna", "small"] {
        std::fs::write(&has, model).unwrap();
        let offered = models_of(codex, folder.path()).unwrap();
        assert_eq!(offered.models[0].id, model);
    }
}
