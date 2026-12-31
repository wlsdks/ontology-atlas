//! Files that took a secret's text over before the commit they are compared from.

use super::*;

const SECRET: &str = "a value of its own";

struct Code {
    scratch: Scratch,
    vault: String,
}

impl Code {
    /// With `tax.ts`, which never held a secret.
    fn new(name: &str) -> Self {
        let (scratch, vault) = vault_in_repository(name);
        let code = Self { scratch, vault };
        code.write("tax.ts", "tax\n");
        code
    }

    fn write(&self, name: &str, text: &str) {
        let path = self.scratch.work.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn remove(&self, name: &str) {
        fs::remove_file(self.scratch.work.join(name)).unwrap();
    }

    fn rename(&self, from: &str, to: &str) {
        let to = self.scratch.work.join(to);
        fs::create_dir_all(to.parent().unwrap()).unwrap();
        fs::rename(self.scratch.work.join(from), to).unwrap();
    }

    fn commit(&self) -> String {
        self.scratch.git(&["add", "-Af"]);
        self.scratch.git(&["commit", "-qm", "code"]);
        self.head()
    }

    fn head(&self) -> String {
        self.scratch.git(&["rev-parse", "HEAD"]).trim().to_string()
    }

    /// Takes the text that `name` has at `commit` off this computer.
    fn lose(&self, commit: &str, name: &str) {
        let id = self
            .scratch
            .git(&["rev-parse", &format!("{commit}:{name}")]);
        let (folder, file) = id.trim().split_at(2);
        self.remove(&format!(".git/objects/{folder}/{file}"));
    }

    fn ask(&self, from: &str, name: &str, earlier_names: &[&str]) -> RecheckDiff {
        let request = RecheckDiffRequest {
            commit: from.into(),
            path: name.into(),
            earlier_names: earlier_names.iter().map(ToString::to_string).collect(),
            source: None,
        };
        git_recheck_diffs(self.vault.clone(), vec![request], 50)
            .unwrap()
            .remove(0)
    }

    fn assert_withheld(&self, from: &str, name: &str) {
        let told = self.ask(from, name, &[]);
        assert!(told.refused && told.diff.is_none(), "{:?}", told.diff);
    }
}

fn with(first: &str, last: &str) -> String {
    let plain: String = (0..12).map(|n| format!("plain text {n}\n")).collect();
    format!("{first}\n{plain}{last}\n")
}

/// Whether an edit put another file's text there cannot be told without the text before it.
#[test]
fn a_file_with_an_earlier_text_missing_is_withheld() {
    let code = Code::new("recheck-past-text-missing");
    code.write(".env", &with(SECRET, "end"));
    let first = code.commit();
    code.rename(".env", "pay.ts");
    code.commit();
    code.write("pay.ts", &with(SECRET, "more"));
    let from = code.commit();
    code.write("pay.ts", &with("nothing", "more"));
    code.write("tax.ts", "more tax\n");
    code.commit();
    code.lose(&first, ".env");
    code.assert_withheld(&from, "pay.ts");
    let tax = code.ask(&from, "tax.ts", &[]);
    assert!(tax.diff.unwrap().contains("+more tax"));
}

#[test]
fn a_file_whose_secret_had_a_text_that_is_missing_is_withheld() {
    let code = Code::new("recheck-past-secret-missing");
    code.write(".env", &with(SECRET, "end"));
    let first = code.commit();
    code.write(".env", &with("another value", "end"));
    code.commit();
    code.rename(".env", "pay.ts");
    let from = code.commit();
    code.write(
        "pay.ts",
        &format!("{}added at the end\n", with("another value", "end")),
    );
    code.commit();
    let shown = code.ask(&from, "pay.ts", &[]);
    assert!(shown.refused, "beside the lines of the text it was");
    code.write("pay.ts", "one\ntwo\n");
    let from = code.commit();
    code.write("pay.ts", "one\nthree\n");
    code.commit();
    assert!(
        code.ask(&from, "pay.ts", &[])
            .diff
            .unwrap()
            .contains("+three")
    );
    code.lose(&first, ".env");
    code.assert_withheld(&from, "pay.ts");
}

#[test]
fn a_secret_is_followed_through_a_name_that_was_a_folder_too() {
    let code = Code::new("recheck-past-folder-name");
    code.write(".env", &with(SECRET, "end"));
    code.write("config/x.ts", "x\n");
    code.commit();
    code.remove("config/x.ts");
    fs::remove_dir(code.scratch.work.join("config")).unwrap();
    code.commit();
    code.rename(".env", "config");
    code.commit();
    code.rename("config", "pay.ts");
    let from = code.commit();
    code.write("pay.ts", &with("nothing", "end"));
    code.commit();
    code.assert_withheld(&from, "pay.ts");
}

#[test]
fn a_folder_with_a_file_that_was_a_secret_is_withheld() {
    let code = Code::new("recheck-past-folder");
    code.write(".env", &with(SECRET, "end"));
    code.write("code/x.ts", "x\n");
    code.commit();
    code.rename(".env", "pay/x.ts");
    let from = code.commit();
    code.write("pay/x.ts", &with("nothing", "end"));
    code.write("code/x.ts", "more x\n");
    code.commit();
    code.assert_withheld(&from, "pay");
    let other = code.ask(&from, "code", &[]);
    assert!(other.diff.unwrap().contains("+more x"));
}

/// The file stands nowhere at the start, and Git follows a side of a merge only by what it kept.
#[test]
fn a_file_that_was_a_secret_and_comes_back_after_the_start_is_withheld() {
    let code = Code::new("recheck-past-comes-back");
    code.write(".env", &with(SECRET, "end"));
    code.commit();
    let trunk = code.scratch.git(&["rev-parse", "--abbrev-ref", "HEAD"]);
    code.scratch.git(&["switch", "-qc", "side"]);
    code.rename(".env", "pay.ts");
    code.commit();
    code.remove("pay.ts");
    let deletion = code.commit();
    code.scratch.git(&["switch", "-q", trunk.trim()]);
    code.remove(".env");
    code.commit();
    code.scratch
        .git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);
    let from = code.head();
    code.scratch.git(&["revert", "--no-edit", &deletion]);
    code.write("new.ts", "new\n");
    code.commit();
    code.assert_withheld(&from, "pay.ts");
    let new = code.ask(&from, "new.ts", &[]);
    assert!(new.diff.unwrap().contains("+new"));
}

#[test]
fn a_file_moved_since_the_start_is_followed_from_its_earlier_name() {
    let code = Code::new("recheck-past-moved-since");
    code.write(".env", &with(SECRET, "end"));
    code.commit();
    code.rename(".env", "old.ts");
    let from = code.commit();
    code.remove("old.ts");
    code.write("pay.ts", &with("nothing", "end"));
    code.commit();
    let pay = code.ask(&from, "pay.ts", &["old.ts"]);
    assert!(pay.refused && pay.diff.is_none(), "{:?}", pay.diff);
}
