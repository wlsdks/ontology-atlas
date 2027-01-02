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

#[test]
fn a_task_begins_with_another_model_only_where_codex_names_one_the_account_lacks() {
    let offers = |named: Option<&str>| {
        let named = named.map_or_else(|| "null".into(), |one| format!("{one:?}"));
        let said: [String; 3] = [
            r#"{"id":2,"result":{"data":[{"model":"small","isDefault":true},{"model":"large"}]}}"#
                .into(),
            format!(r#"{{"id":3,"result":{{"config":{{"model":{named}}}}}}}"#),
            r#"{"id":4,"result":{"account":{"type":"chatgpt"}}}"#.into(),
        ];
        let mut answers = Answers::default();
        for line in said {
            answers.take(format!("{line}\n").as_bytes());
        }
        let offered = answers.offered();
        ModelsOfTasks(move |_: &Path| offered.clone())
    };
    let folder = Path::new("/task");
    let begun = |named| {
        let model = offers(named).in_place_of_theirs(&Codex, folder);
        model.map(|one| one.as_str().to_owned())
    };
    assert_eq!(begun(Some("gone")).as_deref(), Some("small"));
    assert_eq!(begun(Some("large")), None);
    assert_eq!(begun(None), None);
    let asked = offers(Some("gone"));
    let of_another = asked.in_place_of_theirs(&agent_programs::ClaudeCode, folder);
    assert_eq!(of_another, None);
}
