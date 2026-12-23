//! R-TEST-5: `ScriptedProcesses` stands in for `KernelProcesses` in other crates' tests, so both
//! answer one table of cases alike.

use std::path::PathBuf;

use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{ProcessRecord, Processes, Unlisted};
use machine_calls::scripted::{Scripted, ScriptedProcesses};

/// A computer on which `person` runs one stand-in.
struct Scene<S> {
    source: S,
    person: u32,
    stand_in: ProcessKey,
    parent: u32,
    program: PathBuf,
    folder: PathBuf,
    /// Ends the stand-in.
    end: Box<dyn FnOnce(&mut S)>,
}

impl<S: Processes> Scene<S> {
    fn row(&self) -> Option<ProcessRecord> {
        let own = self.source.own().ok()?;
        own.into_iter().find(|row| row.key == self.stand_in)
    }
}

type Case<S> = (&'static str, fn(Scene<S>) -> bool);

/// Each case answers whether the source said what is true of the scene.
fn cases<S: Processes>() -> [Case<S>; 7] {
    [
        ("own-process-with-its-parent", |scene| {
            scene
                .row()
                .is_some_and(|row| row.parent == scene.parent && row.uid == scene.person)
        }),
        ("no-other-person-s-process", |scene| {
            let own = scene.source.own();
            own.is_ok_and(|own| own.iter().all(|row| row.uid == scene.person))
        }),
        ("its-program-and-folder", |scene| {
            let pid = scene.stand_in.pid();
            scene.source.executable(pid).as_ref() == Some(&scene.program)
                && scene.source.working_folder(pid).as_ref() == Some(&scene.folder)
        }),
        ("among-the-running-programs", |scene| {
            let folder = scene.program.parent().expect("a program lies in a folder");
            let programs = scene.source.programs();
            programs.is_ok_and(|programs| programs.any_under(folder))
        }),
        ("gone-between-list-and-read", |mut scene| {
            let was_listed = scene.row().is_some();
            let pid = scene.stand_in.pid();
            (scene.end)(&mut scene.source);
            was_listed
                && scene.source.executable(pid).is_none()
                && scene.source.working_folder(pid).is_none()
        }),
        ("a-number-no-process-has", |scene| {
            scene.source.executable(u32::MAX).is_none()
                && scene.source.working_folder(u32::MAX).is_none()
        }),
        ("a-program-that-is-no-login", |scene| {
            let source = &scene.source;
            source.login_parent(scene.stand_in.pid()).is_none()
                && source.login_parent(u32::MAX).is_none()
        }),
    ]
}

fn scripted() -> Scene<ScriptedProcesses> {
    const PERSON: u32 = 501;
    const PARENT: u32 = 20;
    let process = |pid: u32, uid: u32, program: &str| Scripted {
        record: ProcessRecord {
            key: ProcessKey::fixture_started(pid, 7),
            parent: PARENT,
            uid,
            name: "sleep".into(),
        },
        executable: Some(program.into()),
        working_folder: Some("/repo".into()),
    };
    let stand_in = process(40, PERSON, "/opt/tools/sleep");
    let key = stand_in.record.key;
    Scene {
        source: ScriptedProcesses::running(PERSON, vec![process(1, 0, "/sbin/launchd"), stand_in]),
        person: PERSON,
        stand_in: key,
        parent: PARENT,
        program: "/opt/tools/sleep".into(),
        folder: "/repo".into(),
        end: Box::new(move |source| source.end_after_the_list(key)),
    }
}

#[test]
fn the_scripted_source_answers_each_case_as_it_should() {
    for (case, holds) in cases() {
        assert!(holds(scripted()), "{case}");
    }
}

#[test]
fn a_missing_list_says_why_and_is_never_an_empty_one() {
    for why in [Unlisted::NoSource, Unlisted::Refused] {
        let source = ScriptedProcesses::unlisted(why);
        assert_eq!(source.own(), Err(why));
        assert_eq!(source.programs(), Err(why));
    }
}

#[test]
fn a_list_without_atlas_itself_is_a_refusal() {
    let source = scripted().source;
    source.hide_atlas();
    assert_eq!(
        source.own(),
        Err(Unlisted::Refused),
        "[R-STATE-6] source `process-list` left Atlas itself out and answered a list"
    );
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod on_this_system {
    use std::os::unix::fs::MetadataExt;
    use std::process::{Child, Command, Stdio};

    use machine_calls::processes::KernelProcesses;

    use super::{ProcessKey, Scene, cases, scripted};

    struct Ended(Child);

    impl Ended {
        fn end(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    impl Drop for Ended {
        fn drop(&mut self) {
            self.end();
        }
    }

    fn kernel(folder: &tempfile::TempDir) -> Scene<KernelProcesses> {
        let folder = folder.path().canonicalize().expect("its canonical path");
        let program = std::fs::canonicalize("/bin/sleep").expect("the stand-in's program");
        let child = Command::new(&program)
            .arg("60")
            .current_dir(&folder)
            .stdin(Stdio::null())
            .spawn()
            .expect("the stand-in starts");
        let stand_in = ProcessKey::of_child(&child).expect("its start");
        let mut child = Ended(child);
        Scene {
            source: KernelProcesses,
            person: std::fs::metadata(&folder).expect("the folder").uid(),
            stand_in,
            parent: std::process::id(),
            program,
            folder,
            end: Box::new(move |_| child.end()),
        }
    }

    #[test]
    fn both_sources_answer_every_case_alike() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        for ((case, by_script), (_, by_kernel)) in cases().into_iter().zip(cases()) {
            assert_eq!(
                by_script(scripted()),
                by_kernel(kernel(&folder)),
                "[R-TEST-5] `ScriptedProcesses` answered case `{case}` differently from \
                 `KernelProcesses`"
            );
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
#[test]
fn this_system_answers_no_source_and_no_list() {
    use machine_calls::processes::KernelProcesses;
    assert_eq!(
        KernelProcesses.own(),
        Err(Unlisted::NoSource),
        "[R-STATE-6] source `process-list` has no implementation here and answered a list"
    );
    assert_eq!(KernelProcesses.programs(), Err(Unlisted::NoSource));
}
