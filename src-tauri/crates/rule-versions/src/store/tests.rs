use super::*;

struct Kept {
    around: tempfile::TempDir,
    versions: RuleVersions,
}

fn kept() -> Kept {
    let around = tempfile::tempdir().unwrap();
    let versions = RuleVersions::in_folder(around.path());
    Kept { around, versions }
}

fn rules(text: &str) -> Rules {
    serde_json::from_value(serde_json::json!({ "CLAUDE.md": text })).unwrap()
}

const ONE: VersionNumber = VersionNumber::new(1);
const TWO: VersionNumber = VersionNumber::new(2);

impl Kept {
    fn shared(&self) -> PathBuf {
        self.around.path().join("project.git")
    }

    fn save(&self, text: &str) -> VersionNumber {
        self.versions.save(&self.shared(), &rules(text), 7).unwrap()
    }

    fn now(&self) -> OfAProject {
        self.versions.of(&self.shared()).unwrap()
    }

    fn list(&self) -> PathBuf {
        self.around.path().join(FOLDER).join(LIST)
    }

    fn files(&self) -> usize {
        std::fs::read_dir(self.around.path().join(FOLDER))
            .unwrap()
            .count()
    }
}

#[test]
fn a_press_saves_once_and_a_number_is_never_given_again() {
    let kept = kept();
    assert_eq!(kept.now().next_number(), ONE);
    assert_eq!(
        (kept.save("a"), kept.save("a"), kept.save("b")),
        (ONE, ONE, TWO)
    );
    assert_eq!(kept.files(), 3);
    assert_eq!(kept.versions.same_as(&kept.now(), &rules("a")), Some(ONE));
    kept.versions.delete(&kept.shared(), TWO).unwrap();
    assert_eq!(kept.files(), 2);
    assert_eq!(kept.save("b"), VersionNumber::new(3));
    assert_eq!(kept.versions.rules(&kept.shared(), ONE), Ok(rules("a")));
    assert_eq!(
        kept.versions.rules(&kept.shared(), TWO),
        Err(Unusable::Gone)
    );
}

#[test]
fn nothing_is_saved_of_a_project_without_rules() {
    let kept = kept();
    let saved = kept.versions.save(&kept.shared(), &Rules::default(), 7);
    assert_eq!(saved, Err(NotKept::NothingToSave));
    assert!(!kept.list().exists());
}

#[test]
fn each_project_has_its_own_versions() {
    let kept = kept();
    kept.save("a");
    let other = kept.versions.of(&kept.around.path().join("other.git"));
    assert!(other.unwrap().versions().is_empty());
}

#[test]
fn a_model_goes_back_and_one_in_use_is_not_deleted() {
    let kept = kept();
    let shared = kept.shared();
    kept.save("a");
    kept.save("b");
    let set = |number| kept.versions.set_usual(&shared, "opus", number);
    assert_eq!(set(Some(TWO)), Ok(None));
    assert_eq!(
        kept.versions.delete(&shared, TWO),
        Err(NotKept::UsualOf("opus".to_owned()))
    );
    assert_eq!(set(Some(ONE)), Ok(Some(TWO)));
    assert_eq!(kept.now().usual_of("opus"), Some(ONE));
    assert_eq!(kept.now().usual_of("sonnet"), None);
    assert_eq!(
        set(Some(VersionNumber::new(9))),
        Err(NotKept::NoSuchVersion)
    );
    assert_eq!(set(None), Ok(Some(ONE)));
    assert_eq!(kept.now().usual_of("opus"), None);
}

#[test]
fn what_a_person_said_of_a_model_and_a_version_is_kept() {
    let kept = kept();
    let shared = kept.shared();
    kept.save("a");
    kept.save("b");
    let answered = |number| -> Vec<String> {
        let now = kept.now();
        now.models_answered(number).map(str::to_owned).collect()
    };
    assert!(answered(ONE).is_empty());
    let once = UsualAnswer::JustThisOnce;
    kept.versions.answer(&shared, "opus", ONE, once).unwrap();
    assert_eq!(answered(ONE), ["opus"]);
    assert_eq!(kept.now().usual_of("opus"), None);
    let on = UsualAnswer::FromNowOn;
    kept.versions.answer(&shared, "opus", TWO, on).unwrap();
    assert_eq!(kept.now().usual_of("opus"), Some(TWO));
    assert_eq!(answered(TWO), ["opus"]);
}

#[test]
fn a_changed_copy_is_not_used() {
    let kept = kept();
    kept.save("a");
    let copy = kept.versions.copy_at(kept.now().versions()[0].copy);
    let text = std::fs::read_to_string(&copy).unwrap();
    std::fs::write(&copy, text.replace("\"a\"", "\"b\"")).unwrap();
    let read = || kept.versions.rules(&kept.shared(), ONE);
    assert_eq!(read(), Err(Unusable::Damaged));
    std::fs::write(&copy, r#"{"format":2,"files":{}}"#).unwrap();
    assert_eq!(read(), Err(Unusable::WrittenByNewerAtlas));
    std::fs::remove_file(&copy).unwrap();
    assert_eq!(read(), Err(Unusable::Gone));
    assert_eq!(kept.versions.same_as(&kept.now(), &rules("a")), None);
    assert_eq!(kept.save("a"), TWO, "the same rules can be saved again");
}

#[test]
fn a_newer_list_of_rules_is_kept_as_it_is() {
    let kept = kept();
    kept.save("a");
    let newer = r#"{"format":2,"projects":{}}"#;
    std::fs::write(kept.list(), newer).unwrap();
    assert_eq!(
        kept.versions.of(&kept.shared()),
        Err(Unusable::WrittenByNewerAtlas)
    );
    let saved = kept.versions.save(&kept.shared(), &rules("b"), 7);
    assert_eq!(saved, Err(NotKept::FileUnread));
    assert_eq!(std::fs::read_to_string(kept.list()).unwrap(), newer);
    assert_eq!(kept.files(), 2);
}

#[test]
fn a_newer_copy_of_rules_is_kept_as_it_is() {
    let kept = kept();
    kept.save("a");
    let copy = kept.versions.copy_at(kept.now().versions()[0].copy);
    let newer = r#"{"format":2,"files":{}}"#;
    std::fs::write(&copy, newer).unwrap();
    assert_eq!(write_copy(&copy, &rules("b")), Err(NotKept::NotSaved));
    assert_eq!(std::fs::read_to_string(&copy).unwrap(), newer);
}

#[test]
fn what_a_later_atlas_added_is_written_back() {
    let kept = kept();
    kept.save("a");
    let text = std::fs::read_to_string(kept.list()).unwrap();
    let text = text.replacen("\"lastNumber\"", "\"note\": 5, \"lastNumber\"", 1);
    std::fs::write(kept.list(), text).unwrap();
    kept.save("b");
    let text = std::fs::read_to_string(kept.list()).unwrap();
    assert!(text.contains("\"note\": 5"), "{text}");
}

#[test]
#[cfg(unix)]
fn only_the_person_reads_what_is_saved() {
    use std::os::unix::fs::PermissionsExt as _;
    let kept = kept();
    kept.save("a");
    for entry in std::fs::read_dir(kept.around.path().join(FOLDER)).unwrap() {
        let mode = entry.unwrap().metadata().unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}
